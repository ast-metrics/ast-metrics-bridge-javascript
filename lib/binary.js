'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { Platform } = require('./platform');
const { PINNED_VERSION } = require('./version');
const { open, readText, streamTo } = require('./download');

const REPOSITORY = 'ast-metrics/ast-metrics';

// A truncated download, an HTML error page or a Git LFS pointer are all far
// below this. The real binary weighs tens of megabytes.
const MINIMUM_SIZE = 1048576;

class BinaryProvider {
  constructor(platform, env, output) {
    this.platform = platform || Platform.current();
    this.env = env || process.env;
    this.output = output === undefined ? process.stderr : output;
  }

  // Absolute path to a runnable analyzer, downloading it once if needed.
  async resolve() {
    const provided = this.env.AST_METRICS_BINARY;
    if (provided) {
      return this.validateProvidedBinary(provided);
    }

    const version = await this.version();
    const destination = this.cachedPath(version);

    if (this.isRunnable(destination)) {
      return destination;
    }

    await this.download(this.downloadUrl(version), destination, version);

    return destination;
  }

  validateProvidedBinary(provided) {
    if (!fs.existsSync(provided)) {
      throw new Error('AST_METRICS_BINARY points to "' + provided + '", which does not exist.');
    }

    if (!this.isRunnable(provided)) {
      throw new Error(
        'AST_METRICS_BINARY points to "' + provided + '", which is not executable.\n'
        + 'Try: chmod +x ' + provided
      );
    }

    return provided;
  }

  isRunnable(candidate) {
    try {
      if (!fs.statSync(candidate).isFile()) {
        return false;
      }
    } catch (error) {
      return false;
    }

    if (this.platform.isWindows()) {
      return true;
    }

    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch (error) {
      return false;
    }
  }

  async version() {
    const requested = this.env.AST_METRICS_VERSION;

    if (!requested) {
      return PINNED_VERSION;
    }

    if (requested === 'latest') {
      return this.resolveLatestVersion();
    }

    return requested;
  }

  async resolveLatestVersion() {
    const url = 'https://api.github.com/repos/' + REPOSITORY + '/releases/latest';
    let release;

    try {
      release = JSON.parse(await readText(url, this.env));
    } catch (error) {
      throw new Error(
        'Could not read the latest AST Metrics release from ' + url + '.\n'
        + 'Pin a version instead, with AST_METRICS_VERSION=' + PINNED_VERSION + '.\n'
        + error.message
      );
    }

    if (!release || !release.tag_name) {
      throw new Error(
        'The GitHub API did not return a release tag for ' + REPOSITORY + '.\n'
        + 'Pin a version instead, with AST_METRICS_VERSION=' + PINNED_VERSION + '.'
      );
    }

    return release.tag_name;
  }

  downloadUrl(version) {
    return 'https://github.com/' + REPOSITORY + '/releases/download/' + version + '/' + this.platform.assetName();
  }

  cachedPath(version) {
    const directory = path.join(this.cacheDirectory(), version);

    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

    return path.join(directory, this.platform.assetName());
  }

  cacheDirectory() {
    if (this.env.AST_METRICS_CACHE_DIR) {
      return this.env.AST_METRICS_CACHE_DIR;
    }

    if (this.env.XDG_CACHE_HOME) {
      return path.join(this.env.XDG_CACHE_HOME, 'ast-metrics');
    }

    if (this.env.HOME) {
      return path.join(this.env.HOME, '.cache', 'ast-metrics');
    }

    if (this.env.LOCALAPPDATA) {
      return path.join(this.env.LOCALAPPDATA, 'ast-metrics');
    }

    return path.join(os.tmpdir(), 'ast-metrics-' + this.userIdentifier());
  }

  userIdentifier() {
    if (typeof process.getuid === 'function') {
      return String(process.getuid());
    }

    const user = this.env.USER || this.env.USERNAME;

    return user ? user.replace(/[^A-Za-z0-9_.-]/g, '_') : 'shared';
  }

  // Written to a temporary file next to the destination, then renamed: two
  // parallel runs (a matrix build sharing a cache, say) never see a half
  // written binary.
  async download(url, destination, version) {
    this.write('Downloading AST Metrics ' + version + ' for ' + this.platform.os + ' ' + this.platform.architecture + '...');

    const temporary = destination + '.download.' + process.pid;
    const response = await open(url, this.env, 0);
    let written;

    try {
      written = await streamTo(response, fs.createWriteStream(temporary), (percentage) => {
        this.write('  ' + percentage + '%');
      });
    } catch (error) {
      this.discard(temporary);
      throw new Error('Could not write the downloaded binary to "' + temporary + '": ' + error.message);
    }

    if (written < MINIMUM_SIZE) {
      this.discard(temporary);
      throw new Error(
        'The download from ' + url + ' returned ' + written + ' bytes, which is not a valid binary.\n'
        + 'Check that this version exists, or pin another one with AST_METRICS_VERSION.'
      );
    }

    try {
      if (!this.platform.isWindows()) {
        fs.chmodSync(temporary, 0o755);
      }

      fs.renameSync(temporary, destination);
    } catch (error) {
      this.discard(temporary);
      throw new Error('Could not install the downloaded binary as "' + destination + '": ' + error.message);
    }

    this.write('Done (' + Math.round(written / 1048576) + ' MB).');
  }

  discard(temporary) {
    try {
      fs.unlinkSync(temporary);
    } catch (error) {
      // Nothing to clean up.
    }
  }

  write(message) {
    if (this.output) {
      this.output.write(message + '\n');
    }
  }
}

module.exports = { BinaryProvider, REPOSITORY, MINIMUM_SIZE };
