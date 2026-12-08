// Explicit local-only default. Never point demo builds at a live project.
const localDevelopment = bool.fromEnvironment('RIPPLE_LOCAL', defaultValue: true);
const localHost = String.fromEnvironment('RIPPLE_HOST', defaultValue: '127.0.0.1');
