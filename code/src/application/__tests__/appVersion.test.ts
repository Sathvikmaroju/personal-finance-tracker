import appJson from '../../../app.json';
import { APP_VERSION } from '../appVersion';

// PL7-21: files carry this version, so it must not drift from the one the build ships.
test('APP_VERSION equals the version in app.json', () => {
  expect(APP_VERSION).toBe(appJson.expo.version);
});
