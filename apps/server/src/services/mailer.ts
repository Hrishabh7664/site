import nodemailer from "nodemailer";

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

const host = process.env.SMTP_HOST ?? "mailpit";
const port = Number(process.env.SMTP_PORT ?? "1025");
const secure = process.env.SMTP_SECURE === "true";
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASSWORD;
const from = process.env.MAIL_FROM ?? "CampusVerse <no-reply@local.test>";
const transport = nodemailer.createTransport({ host, port, secure, requireTLS: process.env.NODE_ENV === "production" && !secure, auth: user ? { user, pass } : undefined });

export const mailer: Mailer = {
  async send(to, subject, text) {
    await transport.sendMail({ from, to, subject, text });
  }
};
