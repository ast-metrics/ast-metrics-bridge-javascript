'use strict';

const os = require('os');
const { spawn } = require('child_process');

const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// Runs the analyzer as a child process, wired straight to this process streams
// so that the progress display, the TUI and the MCP server over stdio all keep
// working. Resolves with the exit code to hand back to the shell.
function run(binary, args, options) {
  const settings = options || {};

  return new Promise((resolve, reject) => {
    let child;

    try {
      child = spawn(binary, args, {
        stdio: 'inherit',
        windowsHide: true,
        cwd: settings.cwd,
        env: settings.env,
      });
    } catch (error) {
      reject(startupError(binary, error));
      return;
    }

    // Ctrl+C already reaches the child through the terminal, but a signal sent
    // to the wrapper alone (a CI cancelling the job) must reach it too, and the
    // wrapper has to stay alive until the child is really gone.
    const forward = (signal) => () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill(signal);
      }
    };
    const handlers = FORWARDED_SIGNALS.map((signal) => {
      const handler = forward(signal);
      process.on(signal, handler);
      return { signal, handler };
    });
    const release = () => handlers.forEach(({ signal, handler }) => process.removeListener(signal, handler));

    child.on('error', (error) => {
      release();
      reject(startupError(binary, error));
    });

    child.on('close', (code, signal) => {
      release();

      if (signal) {
        resolve(128 + (os.constants.signals[signal] || 0));
        return;
      }

      resolve(code === null ? 1 : code);
    });
  });
}

function startupError(binary, error) {
  if (error.code === 'ENOENT') {
    return new Error('Could not start "' + binary + '": no such file.');
  }

  if (error.code === 'EACCES') {
    return new Error(
      'Could not start "' + binary + '": the file is not executable.\n'
      + 'Try: chmod +x ' + binary
    );
  }

  return new Error('Could not start "' + binary + '": ' + error.message);
}

module.exports = { run };
