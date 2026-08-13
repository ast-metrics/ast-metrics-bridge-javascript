'use strict';

// Release tag of the analyzer this bridge downloads. It is pinned rather than
// resolved to "latest", so that a locked package-lock.json gives a reproducible
// analysis. The release pipeline of ast-metrics/ast-metrics rewrites this line
// on every release: keep the shape `const PINNED_VERSION = 'vX.Y.Z';`.
const PINNED_VERSION = 'v0.41.1';

module.exports = { PINNED_VERSION };
