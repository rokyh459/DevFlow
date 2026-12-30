/**
 * Public keys that fix the extension's ID. Without one, Chrome makes the ID of an unpacked copy from its folder's
 * path, so it differs per computer, and Google sign-in only works for IDs whose address is on the OAuth client.
 * They go into the manifest at build time, not in apps/extension/manifest.json: DevFlow and DevFlow (dev) share that
 * file but need different IDs to be installed side by side. Changing a key makes Chrome see a new, empty extension.
 */

/** DevFlow: kfdgjlelbchnjeakddeobnobocoologa */
export const RELEASE_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1HApVGwUKAB3n/m4b6VurTSUPPoM1qJ3Mj3TbRf85VCYogq8JfIhA9eh6zhSzNUZTZBvObhq+HsEughffBKkYq+Bipp8fFByp5JRrHnx7Ep9uKu9kSx5VY9N8cSQVvsS6D8VnZAJslz2IXyt5qP1p+jAQq/XkVOMIz1yCaUgvG04udSJOvQzmQtNj7RnVFyD2RPVffEZDKNhImZ0FU7A2ix6SjiJ8m3cARyfTV2hMtYTRi06iaaNqTr72HdA8vKzi/2lfC1FkLxj2a0MJZKXiDGkpdc8Sfl2LYHYaEGRyt0Lib4/kW5i5poKt+LEAtXFDZgH32qqjZoLw8oe0iw3BwIDAQAB'
/** DevFlow (dev), the hot-reload copy. The ID follows from the key. */
export const DEV_ID = 'hbiknkigijdhbhfknneeingpmckmohdl'
export const DEV_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu1Yix2zJ7f/sWunlPwtwgqoVjis5REx7snTXdWFltWdEbehq96+Gi8ddzJbmpe+paoZr8VnmGkLpXbHxe0YAJCYWzShO0ytgUWsATpGpiO4gpFLE902t8CQ0zluW7gQhqwKBx3diaxaPCrImsWZNTIcU/5xrkqIlq02X4f9Ad6W1Fq/1RsabCZGa9GTJ4RrdtJc6nEkXTuZRp2l7cGsyZ2wWl0tDzgQLfKWuijYxzd2wIWq1ZJjyWfCaJikgFXpsDajpwqATxIN+U/1dCrMCUU33ycI9w9lGnFpIjYV0IPaP+63csGDup56xpap521ZFucXcDvii5/y7229woNasCQIDAQAB'
