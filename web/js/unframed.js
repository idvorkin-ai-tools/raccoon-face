// The policy forbids framing where the host sends headers; this covers the rest.
if (window.top !== window) {
  document.body.replaceChildren('Open this page in its own tab.');
  throw new Error('framed');
}
