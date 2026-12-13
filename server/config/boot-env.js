import { validateEnvironment } from './environment.js';
import { installConsoleLogRedaction } from '../services/log-sanitizer.service.js';

installConsoleLogRedaction(console);

let bootEnvironmentConfig;
try {
  bootEnvironmentConfig = validateEnvironment(process.env);
} catch (error) {
  console.error(`[Startup Error] ${error.message}`);
  process.exit(1);
}

export { bootEnvironmentConfig };
