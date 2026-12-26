import { emailProvider, mailer } from '../services/mailer.js';

try{
  await mailer.verify();
  console.log(emailProvider==='smtp'?'SMTP connection and authentication accepted. Inbox delivery is not verified.':'Local Mailpit SMTP connection accepted.');
}catch{
  console.error('Email transport connection or authentication failed.');
  process.exitCode=1;
}
