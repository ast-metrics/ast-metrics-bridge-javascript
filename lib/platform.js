'use strict';

// Names used by the release assets of ast-metrics/ast-metrics:
// ast-metrics_Linux_x86_64, ast-metrics_Darwin_arm64, ast-metrics_Windows_x86_64.exe
const OPERATING_SYSTEMS = {
  linux: 'Linux',
  darwin: 'Darwin',
  win32: 'Windows',
};

const ARCHITECTURES = {
  x64: 'x86_64',
  arm64: 'arm64',
};

const PUBLISHED = {
  Linux: ['x86_64', 'arm64'],
  Darwin: ['x86_64', 'arm64'],
  Windows: ['x86_64'],
};

class Platform {
  constructor(platform, architecture) {
    this.os = OPERATING_SYSTEMS[platform] || platform;
    this.architecture = ARCHITECTURES[architecture] || architecture;
  }

  static current() {
    return new Platform(process.platform, process.arch);
  }

  isWindows() {
    return this.os === 'Windows';
  }

  isSupported() {
    return Object.prototype.hasOwnProperty.call(PUBLISHED, this.os)
      && PUBLISHED[this.os].indexOf(this.architecture) !== -1;
  }

  // Name of the release asset for this platform, which is also the name the
  // binary keeps in the cache.
  assetName() {
    if (!this.isSupported()) {
      throw new Error(this.unsupportedMessage());
    }

    return 'ast-metrics_' + this.os + '_' + this.architecture + (this.isWindows() ? '.exe' : '');
  }

  unsupportedMessage() {
    const supported = Object.keys(PUBLISHED)
      .map((os) => os + ' (' + PUBLISHED[os].join(', ') + ')')
      .join('; ');

    return 'No AST Metrics binary is published for ' + this.os + ' / ' + this.architecture + '.\n'
      + 'Supported platforms: ' + supported + '.\n'
      + 'If you build the binary yourself, point the bridge at it with AST_METRICS_BINARY=/path/to/ast-metrics.';
  }
}

module.exports = { Platform, PUBLISHED };
