/**
 * Email over SMTP: works with any provider that offers SMTP (Amazon SES,
 * Postmark, SendGrid, Mailgun, Google Workspace, your own server).
 */
import nodemailer, { type Transporter } from 'nodemailer';
import type { EmailAdapter } from '../../adapters/types.ts';
import { config } from '../../config.ts';

export class SmtpEmail implements EmailAdapter {
  private transport: Transporter;
  constructor(transport?: Transporter) {
    this.transport =
      transport ??
      nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        // 465 is implicit TLS; 587/25 upgrade with STARTTLS, which is required.
        secure: config.SMTP_PORT === 465,
        requireTLS: config.SMTP_PORT !== 465,
        auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
      });
  }

  async send(msg: { to: string; subject: string; text: string }) {
    await this.transport.sendMail({ from: config.EMAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text });
  }

  /** Connection and login check, used at boot and by the admin health view. */
  verify() {
    return this.transport.verify();
  }
}
