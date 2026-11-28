import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGitBashPath } from '../lib/project.mjs';

test('fromGitBashPath: win32\'de /c/... -> C:/..., diğer platformlarda dokunulmaz', () => {
  assert.equal(fromGitBashPath('/c/Users/a', 'win32'), 'C:/Users/a');
  assert.equal(fromGitBashPath('/d', 'win32'), 'D:/');
  assert.equal(fromGitBashPath('/D/', 'win32'), 'D:/');
  assert.equal(fromGitBashPath('/cd/x', 'win32'), '/cd/x');
  assert.equal(fromGitBashPath('src', 'win32'), 'src');
  assert.equal(fromGitBashPath('C:\\x', 'win32'), 'C:\\x');
  assert.equal(fromGitBashPath('/c/Users/a', 'darwin'), '/c/Users/a');
});
