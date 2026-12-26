import { assert } from '@ember/debug';
import { associateDestroyableChild } from '@ember/destroyable';

import { compatOwner } from './-private/ember-compat.ts';
import { isStandardDecoratorContext } from './-private/standard-decorators.ts';

import type {
  StandardAccessorDecorator,
  StandardAccessorTarget,
  StandardDecoratorContext,
} from './-private/standard-decorators.ts';
import type { Class, Stage1Decorator, Stage1DecoratorDescriptor } from '#types';

const getOwner = compatOwner.getOwner;
const setOwner = compatOwner.setOwner;

type NonKey<K> = K extends string ? never : K extends symbol ? never : K;

/**
 * A util to abstract away the boilerplate of linking of "things" with an owner
 * and making them destroyable.
 *
 * ```js
 * import Component from '@glimmer/component';
 * import { link } from 'reactiveweb/link';
 *
 * class MyClass {  ... }
 *
 * export default class Demo extends Component {
 *   @link(MyClass) myInstance;
 * }
 * ```
 *
 * With standard decorators, the property must be an `accessor`:
 *
 * ```js
 * export default class Demo extends Component {
 *   @link(MyClass) accessor myInstance;
 * }
 * ```
 */
export function link<Instance>(child: Class<Instance>): Stage1Decorator & StandardAccessorDecorator;

/**
 * A util to abstract away the boilerplate of linking of "things" with an owner
 * and making them destroyable.
 *
 * ```js
 * import Component from '@glimmer/component';
 * import { cached } from '@glimmer/tracking';
 * import { link } from 'reactiveweb/link';
 *
 * export default class Demo extends Component {
 *   @cached
 *   get myFunction() {
 *     let instance = new MyClass(this.args.foo);
 *
 *     return link(instance, this);
 *   }
 * }
 * ```
 *
 * NOTE: If args change, as in this example, memory pressure will increase,
 *       as the linked instance will be held on to until the host object is destroyed.
 */
export function link<Child, Other>(child: Child, parent: NonKey<Other>): Child;

/**
 * A util to abstract away the boilerplate of linking of "things" with an owner
 * and making them destroyable.
 *
 * ```js
 * import Component from '@glimmer/component';
 * import { link } from 'reactiveweb/link';
 *
 * class MyClass {  ... }
 *
 * export default class Demo extends Component {
 *   @link myInstance = new MyClass();
 * }
 * ```
 *
 * NOTE: reactive args may not be passed to `MyClass` directly if you wish updates to be observed.
 *   A way to use reactive args is this:
 *
 * ```js
 * import Component from '@glimmer/component';
 * import { tracked } from '@glimmer/tracking';
 * import { link } from 'reactiveweb/link';
 *
 * class MyClass {  ... }
 *
 * export default class Demo extends Component {
 *   @tracked foo = 'bar';
 *
 *   @link myInstance = new MyClass({
 *      foo: () => this.args.foo,
 *      bar: () => this.bar,
 *   });
 * }
 * ```
 *
 * This way, whenever foo() or bar() is invoked within `MyClass`,
 * only the thing that does that invocation will become entangled with the tracked data
 * referenced within those functions.
 *
 * With standard decorators, the property must be an `accessor`:
 *
 * ```js
 * export default class Demo extends Component {
 *   @link accessor myInstance = new MyClass();
 * }
 * ```
 */
export function link(...args: Parameters<Stage1Decorator>): void;

export function link(...args: any[]) {
  if (args.length === 3) {
    /**
     * Uses initializer to get the child
     */
    return linkDecorator(...(args as Parameters<Stage1Decorator>));
  }

  if (args.length === 1) {
    return linkDecoratorFactory(...(args as unknown as [any]));
  }

  if (isStandardDecoratorContext(args[1])) {
    return accessorDecorator(args[0], args[1]);
  }

  // Because TS types assume property decorators might not have a descriptor,
  // we have to cast....
  return directLink(...(args as unknown as [object, object]));
}

function directLink(child: object, parent: object) {
  associateDestroyableChild(parent, child);

  const owner = getOwner(parent);

  if (owner) {
    setOwner(child, owner);
  } else if (parent && 'lookup' in parent && typeof parent.lookup === 'function') {
    setOwner(child, parent as any);
  }

  return child;
}

function linkDecoratorFactory(child: Class<unknown>) {
  return function decoratorPrep(
    ...args: Parameters<Stage1Decorator> | Parameters<StandardAccessorDecorator>
  ) {
    if (isStandardDecoratorContext(args[1])) {
      return accessorDecorator(args[0] as StandardAccessorTarget, args[1], child);
    }

    return linkDecorator(...(args as Parameters<Stage1Decorator>), child);
  };
}

function linkDecorator(
  _prototype: object,
  key: string | symbol,
  descriptor: Stage1DecoratorDescriptor | undefined,
  explicitChild?: Class<unknown>
): void {
  assert(`@link is a stage 1 decorator, and requires a descriptor`, descriptor);
  assert(`@link can only be used with string-keys`, typeof key === 'string');

  const { initializer } = descriptor;

  assert(
    `@link requires an initializer or be used as a decorator factory (\`@link(...))\`). For example, ` +
      `\`@link foo = new MyClass();\` or \`@link(MyClass) foo;\``,
    initializer || explicitChild
  );

  return linkedGetter(function (this: object) {
    // How do you narrow this to a constructor?
    return explicitChild ? new explicitChild() : initializer.call(this);
  }) as unknown as void /* Thanks TS. */;
}

function accessorDecorator(
  target: StandardAccessorTarget,
  context: StandardDecoratorContext,
  explicitChild?: Class<unknown>
) {
  const name = String(context.name);

  assert(
    `With standard decorators, @link can only be used on an accessor. For example, ` +
      `\`@link accessor ${name} = new MyClass();\` or \`@link(MyClass) accessor ${name};\``,
    context.kind === 'accessor'
  );

  return {
    ...linkedGetter(function (this: object) {
      const child = explicitChild ? new explicitChild() : target.get.call(this);

      assert(
        `@link requires an initializer or be used as a decorator factory (\`@link(...))\`). For example, ` +
          `\`@link accessor ${name} = new MyClass();\` or \`@link(MyClass) accessor ${name};\``,
        child
      );

      return child;
    }),
    set() {
      throw new Error(`Cannot set ${name}, because @link manages its value.`);
    },
  };
}

function linkedGetter(create: (this: object) => any) {
  const caches = new WeakMap<object, any>();

  return {
    get(this: object) {
      let child = caches.get(this);

      if (!child) {
        child = create.call(this);

        assert(`Failed to create child instance.`, child);

        associateDestroyableChild(this, child);

        const owner = getOwner(this);

        assert(`Owner was not present on parent. Is instance of ${this.constructor.name}`, owner);

        setOwner(child, owner);

        caches.set(this, child);
        assert(`Failed to create cache for internal resource configuration object`, child);
      }

      return child;
    },
  };
}
