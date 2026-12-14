/**
 * Wire features and field lists this extension build actually honours, sent in the channel hello.
 * These are not the app version: the desktop checks every act step against them before sending.
 */
export const EXTENSION_CAPABILITIES = Object.freeze({
  features: Object.freeze(['guard']),
  stepTypes: Object.freeze(['click', 'type', 'scroll', 'wait', 'back', 'forward', 'confirm']),
  expectFields: Object.freeze(['selector', 'state', 'count', 'text', 'timeoutMs']),
  retryModes: Object.freeze(['safe', 'never', 'safe_with_verify'])
});
