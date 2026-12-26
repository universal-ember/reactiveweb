import { destroy, isDestroyed, registerDestructor } from '@ember/destroyable';
import { getOwner, setOwner } from '@ember/owner';
import { settled } from '@ember/test-helpers';
import { module, test } from 'qunit';
import { setupTest } from 'ember-qunit';

import { cell, resource } from 'ember-resources';
import { link } from 'reactiveweb/link';
import { service } from 'reactiveweb/resource/service';

module('Standard decorators', function (hooks) {
  setupTest(hooks);

  class Child {}

  module('@link', function () {
    test('works with no initializer', async function (assert) {
      class Demo {
        @link(Child) accessor child;
      }

      const demo = new Demo();

      setOwner(demo, this.owner);

      assert.true(demo.child instanceof Child);
      assert.strictEqual(demo.child, demo.child);
      assert.strictEqual(getOwner(demo.child), this.owner);
    });

    test('works with an initializer', async function (assert) {
      class Demo {
        @link accessor child = new Child();
      }

      const demo = new Demo();

      setOwner(demo, this.owner);

      const { child } = demo;

      assert.true(child instanceof Child);
      assert.strictEqual(getOwner(child), this.owner);

      registerDestructor(child, () => assert.step('destroyed'));
      destroy(demo);
      await settled();

      assert.true(isDestroyed(child));
      assert.verifySteps(['destroyed']);
    });

    test('each instance has its own child', async function (assert) {
      class Demo {
        @link accessor child = new Child();
      }

      const a = new Demo();
      const b = new Demo();

      setOwner(a, this.owner);
      setOwner(b, this.owner);

      assert.notStrictEqual(a.child, b.child);
    });

    test('cannot be set', async function (assert) {
      class Demo {
        @link accessor child = new Child();
      }

      assert.throws(() => (new Demo().child = new Child()), /Cannot set child/);
    });

    test('a field that is not an accessor has a helpful error', async function (assert) {
      assert.throws(() => {
        class Demo {
          @link child = new Child();
        }

        new Demo();
      }, /@link accessor child/);
    });
  });

  module('@service', function () {
    test('works', async function (assert) {
      const count = cell(1);
      const Counter = resource(() => count.current);

      class Demo {
        @service(Counter) accessor count;
      }

      const demo = new Demo();

      setOwner(demo, this.owner);

      assert.strictEqual(demo.count, 1);

      count.current = 2;

      assert.strictEqual(demo.count, 2);
      assert.throws(() => (demo.count = 3), /Cannot set count/);
    });

    test('a field that is not an accessor has a helpful error', async function (assert) {
      assert.throws(() => {
        class Demo {
          @service(resource(() => 1)) count;
        }

        new Demo();
      }, /@service\(MyService\) accessor count/);
    });
  });
});
