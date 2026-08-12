/**
 * `npm run email:test` — verifies the configured email provider end-to-end.
 *
 * With a working SMTP config it sends a real test message to ADMIN_EMAIL and
 * exits 0. If email is unconfigured/incomplete it explains exactly what is
 * missing and exits 1 — it never pretends an email was delivered.
 */
import { loadConfig, loadEnvFile } from './config.js';
import { createEmailService } from './services/emailService.js';

loadEnvFile();
const config = loadConfig();
const service = createEmailService(config);

console.log(`Provider : ${config.email.provider}`);
console.log(`To       : ${config.adminEmail}`);

if (config.email.provider !== 'smtp') {
  console.log('\nEMAIL_PROVIDER is not "smtp" — no real email is sent in this mode.');
  console.log('Set EMAIL_PROVIDER=smtp in .env and re-run to test real delivery.');
  process.exit(1);
}

if (!config.email.smtpHost) {
  console.log('\nSMTP_HOST is missing. Set SMTP_HOST=smtp.gmail.com in .env.');
  process.exit(1);
}

if (!config.email.smtpUser || !config.email.smtpPassword) {
  console.log('\nSMTP_USER or SMTP_PASSWORD is missing.');
  console.log('For Gmail: enable 2-Step Verification, create an App Password at');
  console.log('  https://myaccount.google.com/apppasswords');
  console.log('and paste the 16-character App Password into SMTP_PASSWORD in .env.');
  console.log('(Never use your normal Gmail login password here.)');
  process.exit(1);
}

const result = await service.sendTest(config.adminEmail);

if (result.delivered) {
  console.log(`\n✅ Test email delivered to ${result.to} (messageId: ${result.messageId}).`);
  process.exit(0);
}

console.log('\n❌ Test email was NOT delivered.');
if (result.error) {
  console.log(`   Error: ${result.error}`);
}
console.log('   Common fixes:');
console.log('   - "Invalid login / 535" → wrong App Password, or 2-Step Verification not enabled.');
console.log('   - Check SMTP_USER is the full Gmail address and SMTP_PORT=587.');
console.log('   - Gmail occasionally blocks new sign-ins: try https://accounts.google.com/DisplayUnlockCaptcha');
process.exit(1);
