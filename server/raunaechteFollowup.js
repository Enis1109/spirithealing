import nodemailer from 'nodemailer';

// Only subsequent programme messages use this mailbox. Never inherit site SMTP settings.
export const raunaechteMailbox = 'info@spirit-healing.tr';

export function programmeAddress(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[a-z0-9!#$%&'*+/=?^_{}|~-]+(?:\.[a-z0-9!#$%&'*+/=?^_{}|~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(email)
    ? email : null;
}

// No welcome, newsletter, workbook or daily triggers here. Accept one rendered mail at a time.
export function createRaunaechteSender(env, createTransport = nodemailer.createTransport) {
  if (!env.RAUNAECHTE_INFO_SMTP_PASSWORD) throw new Error('raunaechte_smtp_missing');
  const transport = createTransport({
    host: 'smtp.hostinger.com', port: 465, secure: true,
    auth: { user: raunaechteMailbox, pass: env.RAUNAECHTE_INFO_SMTP_PASSWORD },
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false,
  });
  const send = async (to, { subject, text, html, attachments }, deliveryId) => {
    const email = programmeAddress(to);
    if (!email || !subject || /[\r\n]/.test(subject) || !text || !html) throw new Error('raunaechte_invalid_mail');
    const result = await transport.sendMail({
      from: { name: 'Spirit Healing', address: raunaechteMailbox },
      replyTo: raunaechteMailbox, to: { address: email },
      envelope: { from: raunaechteMailbox, to: [email] },
      messageId: /^[0-9a-f]{64}$/.test(deliveryId) ? '<rn-' + deliveryId + '@spirit-healing.tr>' : undefined,
      subject, text, html, ...(attachments ? {attachments} : {}),
    });
    if (result?.accepted?.length !== 1 || programmeAddress(result.accepted[0]) !== email
        || result.rejected?.length) throw new Error('raunaechte_delivery_review');
  };
  send.verify = () => transport.verify();
  return send;
}
