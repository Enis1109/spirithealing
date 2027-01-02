import nodemailer from "nodemailer";
import { getWebinarEmailCopy } from "./webinarEmailCopy.js";
import { liveEmail, liveCalendar } from "./liveTalkConfig.js";

const requiredVariables = ["SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM"];
const missingVariables = requiredVariables.filter((name) => !process.env[name]);

if (missingVariables.length > 0) {
    throw new Error(`Missing mail configuration: ${missingVariables.join(", ")}`);
}

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.hostinger.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE ?? "true") !== "false",
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD,
    },
});

// Bound admin resend requests without changing existing registration mail.
const accessResendTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.hostinger.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE ?? "true") !== "false",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
});

const notificationRecipient = process.env.CONTACT_NOTIFICATION_TO || "info@spirit-healing.tr";

// Submission is already durable when these messages are sent. Keep SMTP stalls
// bounded without changing timeouts for the existing mail workflows.
const closingTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.hostinger.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE ?? 'true') !== 'false',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
});

// Transactional only. The personal bearer link is never included in admin notifications or logs.
export const buildCalendarIntakeMail = ({email,url,messageId,contractText}) => {
    if(typeof contractText!=='string' || contractText.length<150 || contractText.length>16000) throw new Error('calendar_contract_attachment_required');
    return {
        from:process.env.SMTP_FROM,to:email,replyTo:notificationRecipient,messageId,
        subject:"Spirit Healing Rauhnachtskalender 2027 – dein Fragebogen",
        text:`Hallo du lieber Mensch,\n\ndeine Buchung des Spirit Healing Rauhnachtskalenders 2027 ist bestätigt. Vielen Dank!\n\nWas du gesät hast, darf wachsen. Mit den Wünschen, Bildern und Gefühlen aus deinen Rauhnächten gestalten wir deinen persönlichen Kalender, der dich durch das Jahr begleiten darf.\n\nHalte dafür deine dreizehn Rauhnachtszettel und deine Notizen zu den Meditationen bereit. Im Fragebogen wählst du, ob du deinen Kalender selbst ausdrucken oder digital ausfüllen möchtest. Für jeden Monat kannst du uns deinen Begriff oder Wunsch, das Bild oder die Szene aus deiner Meditation und das dazugehörige Gefühl beschreiben. Deine gewünschte Aufschrift, besondere Gestaltungswünsche und den dreizehnten Wunsch kannst du freiwillig ergänzen. Was sich nicht gezeigt hat oder was du nicht teilen möchtest, darf offenbleiben.\n\nHier geht es zu deinem persönlichen Fragebogen:\n\n${url}\n\nNutze bitte die E-Mail-Adresse deiner Buchung. Dein persönlicher Link gilt 30 Tage. Der Fragebogen lässt sich darüber einmalig erfolgreich absenden. Teile ihn nicht mit anderen. Falls du Hilfe benötigst, antworte uns einfach auf diese E-Mail.\n\nVon Herzen\nSelcan & Sabine ❤️❤️`,
        attachments:[{filename:"Spirit Healing Rauhnachtskalender 2027 - Vertragsbestätigung.txt",
            content:Buffer.from(contractText,'utf8'),contentType:"text/plain; charset=utf-8",
            contentDisposition:"attachment"}],
        disableFileAccess:true,disableUrlAccess:true,
    };
};
export const sendCalendarIntake = async (details) => {
    const result = await closingTransporter.sendMail(buildCalendarIntakeMail(details));
    if (!result.accepted?.some(address=>String(address).toLowerCase()===details.email.toLowerCase()) || result.rejected?.length) throw new Error("calendar_intake_not_accepted");
};

export const buildCalendarWithdrawalReceipt = ({email,receiptText,messageId}) => {
    if(typeof receiptText!=='string'||receiptText.length<100||receiptText.length>4000) throw new Error('withdrawal_receipt_required');
    return {from:process.env.SMTP_FROM,to:email,replyTo:notificationRecipient,messageId,
        subject:"Spirit Healing – Eingangsbestätigung deines Widerrufs",
        text:receiptText,disableFileAccess:true,disableUrlAccess:true};
};
export const sendCalendarWithdrawalReceipt = async details => {
    const result=await closingTransporter.sendMail(buildCalendarWithdrawalReceipt(details));
    if(!result.accepted?.some(address=>String(address).toLowerCase()===details.email.toLowerCase())||result.rejected?.length)throw new Error('withdrawal_receipt_not_accepted');
};

export const sendClosingNotification = async ({ reference }) => {
    const adminUrl = new URL('/admin', process.env.PUBLIC_BASE_URL || 'https://spirit-healing.tr').href;
    const result = await closingTransporter.sendMail({ from: process.env.SMTP_FROM, to: notificationRecipient,
        subject: 'Ein neuer Abschlussfragebogen ist eingegangen',
        text: `Ein Abschlussfragebogen ist gespeichert.\n\nReferenz: ${reference}\n\nDie Antworten, Wünsche zur Fortsetzung und der Vergleich mit dem Startfragebogen liegen im geschützten Admin-Bereich unter „Abschlussbögen“:\n${adminUrl}\n\nVon Herzen\nSelcan und Sabine` });
    if (!result.accepted?.length || result.rejected?.length) throw new Error('closing_notification_not_accepted');
};

export const sendClosingConfirmation = async ({ name, email }) => {
    const result = await closingTransporter.sendMail({ from: process.env.SMTP_FROM, to: email, replyTo: notificationRecipient,
        subject: 'Dein Abschlussfragebogen ist bei uns angekommen',
        text: `Hallo ${name},\n\nvielen lieben Dank, dass du dir Zeit für deinen Abschlussfragebogen genommen und deine Erfahrungen mit uns geteilt hast. Dein Fragebogen ist bei uns eingegangen.\n\nWir lesen deine Antworten in Ruhe und schauen gemeinsam auf deinen persönlichen Weg durch diese acht Wochen. Innerhalb von drei Tagen schicken wir dir deine ausführliche persönliche Auswertung mit einer Empfehlung für deine nächsten Schritte.\n\nDanke für dein Vertrauen und für die gemeinsame Zeit mit dir.\n\nVon Herzen\nSelcan und Sabine` });
    if (!result.accepted?.some(address => String(address).toLowerCase() === email.toLowerCase()) || result.rejected?.length) throw new Error('closing_confirmation_not_accepted');
};

// Group reminders hold a membership lock until SMTP handoff. Bound network
// stalls without changing timeouts for any of the existing mail workflows.
const experienceTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.hostinger.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE ?? 'true') !== 'false',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
});

export const sendExperienceReminder = async ({ email, subject, text, html, messageId }) => {
    const result = await experienceTransporter.sendMail({ from: process.env.SMTP_FROM, to: email,
        replyTo: notificationRecipient, subject, text, html, messageId });
    if (!result.accepted?.some(address => String(address).toLowerCase() === email.toLowerCase())) {
        throw new Error('experience_recipient_not_accepted');
    }
};

const escapeHtml = (value) => String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export const sendRaunaechteWelcome = async ({ email, subject, text, messageId, invoiceUrl, zoomUrl, combinedWorkbook, attachments, socialLinks }) => {
    const combined = combinedWorkbook && !invoiceUrl;
    const paragraphs = text.split("\n\n")
        .filter(paragraph => !combined || !paragraph.startsWith("Spirit Healing | "))
        .map(paragraph => combined && /^(Dein Workbook|Für heute Abend|Für dein Wunschritual|Vom 25\. Dezember bis zum 5\. Januar)$/.test(paragraph)
            ? `<h2 style="font-family:Georgia,serif;font-size:21px;color:#18524c;margin:20px 0 12px">${escapeHtml(paragraph)}</h2>`
            : `<p style="margin:0 0 18px;line-height:1.7">${escapeHtml(paragraph).replaceAll("\n", "<br>")}</p>`).join("");
    const invoiceButton = invoiceUrl
        ? `<p><a href="${escapeHtml(invoiceUrl)}" style="display:inline-block;background:#18524c;color:#fffaf2;padding:13px 21px;border-radius:24px;text-decoration:none;font-weight:bold">PDF-Rechnung herunterladen</a></p>` : "";
    const joinButton = zoomUrl
        ? `<p><a href="${escapeHtml(zoomUrl)}" style="display:inline-block;background:#18524c;color:#fffaf2;padding:13px 21px;border-radius:24px;text-decoration:none;font-weight:bold">Zum Zoom-Raum</a></p>` : "";
    const directLink = invoiceUrl || zoomUrl;
    const cover = combinedWorkbook && !invoiceUrl ? '<img src="cid:rn-welcome-cover-2026-27" alt="Rauhnächte 2026/27 – Spirit Healing" width="260" style="display:block;width:100%;max-width:260px;height:auto;margin:0 auto 26px;border-radius:12px" />' : "";
    const socials = combinedWorkbook && !invoiceUrl && Array.isArray(socialLinks)
        ? '<p style="margin-top:24px">' + socialLinks.map(([name,url]) => '<a href="' + escapeHtml(url) + '" style="display:inline-block;color:#18524c;background:#e4f1eb;margin:4px;padding:8px 11px;border-radius:20px;text-decoration:none">' + escapeHtml(name) + '</a>').join('') + '</p>' : "";

    const result = await closingTransporter.sendMail({
        from: process.env.SMTP_FROM, to: email, replyTo: notificationRecipient, subject, messageId,
        text: directLink ? `${text}\n\n${directLink}` : text,
        html: `<div lang="de" style="background:#edf4f0;padding:24px 12px;font-family:Arial,sans-serif;color:#173c39"><div style="max-width:590px;margin:auto;background:#fffaf2;padding:28px;border-radius:16px;border-top:4px solid #25a99d"><p style="font-size:12px;letter-spacing:2px;color:#775923">SPIRIT HEALING</p><h1 style="font-family:Georgia,serif;font-size:29px;line-height:1.2">${escapeHtml(subject)}</h1>${cover}${paragraphs}${invoiceButton}${joinButton}${socials}</div></div>`,
        ...(combinedWorkbook && !invoiceUrl ? {attachments, disableFileAccess:true, disableUrlAccess:true} : {}),
    });
    if (!result.accepted?.some((address) => String(address).toLowerCase() === email.toLowerCase())) {
        throw new Error("raunaechte_recipient_not_accepted");
    }
};

export const sendLiveTalkEmail = async (details) => {
    const copy = liveEmail(details);
    await transporter.sendMail({
        from: process.env.SMTP_FROM, to: details.email, replyTo: notificationRecipient,
        subject: copy.subject, text: copy.text, messageId: details.messageId,
        html: `<div style="background:#edf4f0;padding:28px 12px;font-family:Arial,sans-serif;color:#173c39"><div style="max-width:620px;margin:auto;background:#fffaf2;padding:32px;border-radius:20px"><p style="color:#806519;letter-spacing:2px">SPIRIT HEALING</p><h1 style="font-family:Georgia,serif;font-size:28px">${escapeHtml(copy.subject)}</h1><div style="white-space:pre-wrap;line-height:1.7">${escapeHtml(copy.text)}</div><p style="margin:28px 0"><a href="${escapeHtml(details.joinUrl)}" style="display:inline-block;background:#d4af37;color:#034f52;padding:14px 24px;border-radius:24px;text-decoration:none;font-weight:bold">Zum Live-Vortrag in Zoom</a></p><p><a href="${escapeHtml(details.manageUrl)}" style="color:#087478">Anmeldung ansehen oder absagen</a></p></div></div>`,
        attachments: details.kind === "confirmation" ? [{ filename: "Spirit-Healing-Live.ics", content: liveCalendar(details.joinUrl, details.event), contentType: "text/calendar; charset=utf-8; method=PUBLISH" }] : [],
    });
};

export const sendContactNotification = async ({ id, name, email, phone, topic, message, newsletterConsent }) => {
    const lines = [
        `Neue Kontaktanfrage #${id}`,
        "",
        `Name: ${name}`,
        `E-Mail: ${email}`,
        `Telefon: ${phone || "–"}`,
        `Anliegen: ${topic}`,
        `Newsletter gewünscht: ${newsletterConsent ? "Ja – Bestätigung ausstehend" : "Nein"}`,
        "",
        "Nachricht:",
        message,
    ];

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: notificationRecipient,
        replyTo: email,
        subject: `Kontaktanfrage: ${topic}`,
        text: lines.join("\n"),
    });
};

const getZepterBankDetails = () => {
    const required = ["ZEPTER_BANK_ACCOUNT_NAME", "ZEPTER_BANK_IBAN", "ZEPTER_BANK_BIC"];
    const missing = required.filter((name) => !String(process.env[name] || "").trim());
    if (missing.length > 0) {
        throw new Error(`Missing Zepter bank configuration: ${missing.join(", ")}`);
    }

    return {
        accountName: process.env.ZEPTER_BANK_ACCOUNT_NAME.trim(),
        iban: process.env.ZEPTER_BANK_IBAN.trim(),
        bic: process.env.ZEPTER_BANK_BIC.trim(),
    };
};

export const sendZepterBankTransferConfirmation = async ({ name, email, paymentPlan }) => {
    const bank = getZepterBankDetails();
    const isInstallmentPlan = paymentPlan === "installments";
    const paymentLabel = isInstallmentPlan ? "Erste Rate: 355 €" : "Einmalzahlung: 690 €";
    const installmentNote = isInstallmentPlan
        ? "Die zweite und letzte Rate über 355 € wird 30 Tage nach der ersten Zahlung fällig."
        : "Mit dieser Überweisung ist dein Teilnahmebeitrag vollständig bezahlt.";
    const subject = "Schön, dass du mit uns auf den Weg gehst – deine Überweisungsdaten";
    const reference = `ZEPTER – ${name}`;
    const greeting = `Hallo ${name},`;
    const welcome = "wie schön, dass du dich mit uns auf den Weg machen möchtest und bei „Das Zepter übernehmen“ dabei sein willst.";
    const nextStep = "Bitte überweise den unten genannten Betrag. Sobald deine Zahlung bei uns eingegangen ist, ist dein Platz verbindlich gebucht.";
    const closing = "Wir freuen uns sehr auf diese gemeinsame Reise mit dir.";

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        replyTo: notificationRecipient,
        subject,
        text: [
            greeting,
            "",
            welcome,
            "",
            nextStep,
            "",
            paymentLabel,
            installmentNote,
            "",
            `Kontoinhaberin: ${bank.accountName}`,
            `IBAN: ${bank.iban}`,
            `BIC: ${bank.bic}`,
            `Verwendungszweck: ${reference}`,
            "",
            closing,
            "",
            "Von Herzen",
            "Sabine & Selcan",
            "Spirit Healing",
        ].join("\n"),
        html: `
            <div style="margin:0;background:#eaf3f1;padding:30px 12px;font-family:Arial,sans-serif;color:#163f41">
                <div style="max-width:640px;margin:0 auto;overflow:hidden;border-radius:28px;background:#fffaf2;box-shadow:0 16px 44px rgba(1,47,49,.16)">
                    <div style="background:linear-gradient(145deg,#054e51,#087478);padding:36px 28px;text-align:center;color:#fff">
                        <div style="font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#e8ca67">Spirit Healing</div>
                        <h1 style="margin:14px auto 0;max-width:520px;font-size:29px;line-height:1.22">Schön, dass du mit uns auf den Weg gehst</h1>
                    </div>
                    <div style="padding:34px 28px;line-height:1.65">
                        <p style="margin:0 0 14px;font-size:18px">${escapeHtml(greeting)}</p>
                        <p style="margin:0 0 15px">${escapeHtml(welcome)}</p>
                        <p style="margin:0 0 26px">${escapeHtml(nextStep)}</p>
                        <div style="border:1px solid #d8bd60;border-radius:20px;background:#f8f0d6;padding:22px">
                            <div style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#6d5b20">Deine Buchung</div>
                            <div style="margin-top:7px;font-size:23px;font-weight:700;color:#075f62">${escapeHtml(paymentLabel)}</div>
                            <p style="margin:9px 0 0;color:#456668">${escapeHtml(installmentNote)}</p>
                        </div>
                        <div style="margin-top:24px;border-radius:20px;background:#eef6f3;padding:22px">
                            <div style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#557072">Kontodaten</div>
                            <table role="presentation" style="margin-top:12px;width:100%;border-collapse:collapse;font-size:15px;line-height:1.55">
                                <tr><td style="padding:5px 12px 5px 0;color:#557072;vertical-align:top">Kontoinhaberin</td><td style="padding:5px 0;font-weight:700">${escapeHtml(bank.accountName)}</td></tr>
                                <tr><td style="padding:5px 12px 5px 0;color:#557072;vertical-align:top">IBAN</td><td style="padding:5px 0;font-weight:700;word-break:break-all">${escapeHtml(bank.iban)}</td></tr>
                                <tr><td style="padding:5px 12px 5px 0;color:#557072;vertical-align:top">BIC</td><td style="padding:5px 0;font-weight:700">${escapeHtml(bank.bic)}</td></tr>
                                <tr><td style="padding:5px 12px 5px 0;color:#557072;vertical-align:top">Verwendungszweck</td><td style="padding:5px 0;font-weight:700">${escapeHtml(reference)}</td></tr>
                            </table>
                        </div>
                        <p style="margin:26px 0 0">${escapeHtml(closing)}</p>
                        <p style="margin:24px 0 0;color:#557072">Von Herzen<br><strong>Sabine &amp; Selcan</strong><br>Spirit Healing</p>
                        <p style="margin:24px 0 0;border-top:1px solid #d8e3df;padding-top:18px;font-size:13px;color:#607779">Du hast diese E-Mail erhalten, weil du auf unserer Zepter-Seite die Zahlung per Überweisung gewählt hast. Falls das nicht von dir war, antworte uns bitte kurz auf diese E-Mail.</p>
                    </div>
                </div>
            </div>
        `,
    });
};

export const sendMemberAccessEmail = async ({
    name,
    email,
    locale,
    accessUrl,
    newsletterConsent,
    newsletterOfferUrl,
    includeNewsletterOffer = true,
}) => {
    const isTurkish = locale === "tr";
    const subject = isTurkish
        ? "Spirit Healing üye alanına erişimin"
        : "Dein Zugang zum Spirit Healing Mitgliederbereich";
    const greeting = isTurkish ? `Merhaba ${name},` : `Hallo ${name},`;
    const intro = isTurkish
        ? "Ücretsiz üye alanına giriş yapmak ve seminer kaydına erişmek için aşağıdaki düğmeye tıkla. Kişisel erişim bağlantın kalıcıdır ve daha sonra yeniden kullanılabilir."
        : "Klicke auf den folgenden Button, um den kostenlosen Mitgliederbereich zu öffnen. Dein persönlicher Zugangslink bleibt dauerhaft gültig und kann später erneut verwendet werden.";
    const accessButton = isTurkish ? "Üye alanını aç" : "Mitgliederbereich öffnen";
    const newsletterText = newsletterConsent
        ? (isTurkish
            ? "Bülten aboneliğini seçtin. Aboneliğini onaylaman için sana ayrı bir e-posta gönderdik."
            : "Du hast den Newsletter ausgewählt. Zur Bestätigung erhältst du eine separate E-Mail.")
        : (isTurkish
            ? "Yeni seminer ve eğitimlerden haberdar olmak istersen aşağıdaki düğmeyle bültene açıkça abone olabilirsin."
            : "Wenn du über neue Vorträge und Seminare informiert werden möchtest, kannst du den Newsletter mit dem folgenden Button ausdrücklich abonnieren.");
    const newsletterButton = isTurkish ? "Bültene abone ol" : "Newsletter abonnieren";
    const ignore = isTurkish
        ? "Bu erişimi sen istemediysen e-postayı görmezden gelebilirsin."
        : "Falls du diesen Zugang nicht angefordert hast, kannst du diese E-Mail ignorieren.";

    const textLines = [greeting, "", intro, "", accessUrl];
    if (includeNewsletterOffer) {
        textLines.push("", newsletterText);
        if (!newsletterConsent) textLines.push(newsletterOfferUrl);
    }
    textLines.push("", ignore);

    const delivery = await (includeNewsletterOffer ? transporter : accessResendTransporter).sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        replyTo: notificationRecipient,
        subject,
        text: textLines.join("\n"),
        html: `
            <div style="margin:0;background:#edf5f3;padding:28px 12px;font-family:Arial,sans-serif;color:#143b3d">
                <div style="max-width:640px;margin:0 auto;overflow:hidden;border-radius:26px;background:#fffaf2;box-shadow:0 16px 44px rgba(1,47,49,.16)">
                    <div style="background:#075f62;padding:34px 28px;text-align:center;color:#fff">
                        <div style="font-size:12px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#e5c75c">Spirit Healing</div>
                        <h1 style="margin:14px 0 0;font-size:29px;line-height:1.2">${escapeHtml(subject)}</h1>
                    </div>
                    <div style="padding:32px 28px;line-height:1.65">
                        <p style="margin:0 0 14px;font-size:18px">${escapeHtml(greeting)}</p>
                        <p style="margin:0 0 26px">${escapeHtml(intro)}</p>
                        <p style="margin:0 0 30px;text-align:center">
                            <a href="${escapeHtml(accessUrl)}" style="display:inline-block;border-radius:999px;background:#d4af37;padding:14px 24px;color:#034f52;text-decoration:none;font-size:16px;font-weight:700">${escapeHtml(accessButton)}</a>
                        </p>
                        ${includeNewsletterOffer ? `<div style="border-top:1px solid #d8e3df;padding-top:24px">
                            <p style="margin:0 0 16px">${escapeHtml(newsletterText)}</p>
                            ${newsletterConsent ? "" : `<p style="margin:0"><a href="${escapeHtml(newsletterOfferUrl)}" style="display:inline-block;border:1px solid #087478;border-radius:999px;padding:11px 18px;color:#075f62;text-decoration:none;font-weight:700">${escapeHtml(newsletterButton)}</a></p>`}
                        </div>` : ""}
                        <p style="margin:26px 0 0;font-size:13px;color:#557072">${escapeHtml(ignore)}</p>
                        <p style="margin:24px 0 0;font-size:14px;color:#557072">Herzlich · Sevgiler<br><strong>Sabine &amp; Selcan</strong><br>Spirit Healing</p>
                    </div>
                </div>
            </div>
        `,
    });
    return { accepted: delivery.accepted || [], rejected: delivery.rejected || [], sender: process.env.SMTP_FROM };
};

export const sendMemberPasswordResetEmail = async ({ name, email, locale, resetUrl }) => {
    const isTurkish = locale === "tr";
    const subject = isTurkish
        ? "Spirit Healing şifreni yenile"
        : "Dein neues Passwort für Spirit Healing";
    const greeting = isTurkish ? `Merhaba ${name},` : `Hallo ${name},`;
    const intro = isTurkish
        ? "Üye alanın için yeni bir şifre belirlemek üzere aşağıdaki düğmeye tıkla. Bağlantı bir saat geçerlidir."
        : "Über den folgenden Button kannst du ein neues Passwort für deinen Mitgliederbereich festlegen. Der Link ist eine Stunde gültig.";
    const button = isTurkish ? "Yeni şifre belirle" : "Neues Passwort festlegen";
    const ignore = isTurkish
        ? "Bu isteği sen göndermediysen e-postayı görmezden gelebilirsin. Mevcut erişimin değişmez."
        : "Falls du das nicht angefordert hast, kannst du diese E-Mail ignorieren. Dein bisheriger Zugang bleibt unverändert.";

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        replyTo: notificationRecipient,
        subject,
        text: `${greeting}\n\n${intro}\n\n${resetUrl}\n\n${ignore}`,
        html: `
            <div style="margin:0;background:#edf7f5;padding:28px 12px;font-family:Arial,sans-serif;color:#143b3d">
                <div style="max-width:640px;margin:0 auto;overflow:hidden;border-radius:26px;background:#fffaf2;box-shadow:0 16px 44px rgba(1,47,49,.14)">
                    <div style="background:#168e91;padding:34px 28px;text-align:center;color:#fff">
                        <div style="font-size:12px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#ffe08a">Spirit Healing</div>
                        <h1 style="margin:14px 0 0;font-size:29px;line-height:1.2">${escapeHtml(subject)}</h1>
                    </div>
                    <div style="padding:32px 28px;line-height:1.65">
                        <p style="margin:0 0 14px;font-size:18px">${escapeHtml(greeting)}</p>
                        <p style="margin:0 0 26px">${escapeHtml(intro)}</p>
                        <p style="margin:0 0 30px;text-align:center">
                            <a href="${escapeHtml(resetUrl)}" style="display:inline-block;border-radius:999px;background:#d4af37;padding:14px 24px;color:#034f52;text-decoration:none;font-size:16px;font-weight:700">${escapeHtml(button)}</a>
                        </p>
                        <p style="margin:0;font-size:13px;color:#557072">${escapeHtml(ignore)}</p>
                        <p style="margin:24px 0 0;font-size:14px;color:#557072">Herzlich · Sevgiler<br><strong>Sabine &amp; Selcan</strong><br>Spirit Healing</p>
                    </div>
                </div>
            </div>
        `,
    });
};

export const sendEventConfirmation = async ({
    name,
    email,
    locale,
    newsletterConsent,
    newsletterOfferUrl,
    zoomUrl,
}) => {
    const isTurkish = locale === "tr";
    const subject = isTurkish
        ? "Kaydın tamamlandı – Zoom bağlantın burada"
        : "Schön, dass du dabei bist – dein Zoom-Zugang";
    const greeting = isTurkish ? `Merhaba ${name},` : `Hallo ${name},`;
    const welcome = isTurkish
        ? "Kaydın tamamlandı. Aramızda olacağın için çok mutluyuz."
        : "deine Anmeldung ist vollständig. Wir freuen uns sehr, dass du dabei bist.";
    const eventTitle = isTurkish
        ? "Hayatına aslında kim karar veriyor?"
        : "Wer entscheidet eigentlich dein Leben?";
    const eventDetails = isTurkish
        ? "26 Temmuz 2026 · Türkiye saatiyle 11:00 · Zoom üzerinden canlı"
        : "26. Juli 2026 · 10:00 Uhr (Berlin) · live über Zoom";
    const zoomButton = isTurkish ? "Zoom seminerine katıl" : "Zum Zoom-Vortrag";
    const keepLink = isTurkish
        ? "Bu e-postayı seminer bitene kadar saklamanı öneririz."
        : "Bewahre diese E-Mail am besten bis zum Vortrag auf.";
    const newsletterText = newsletterConsent
        ? (isTurkish
            ? "Bülten aboneliğini seçtin. Aboneliğini onaylaman için sana ayrı bir e-posta gönderdik."
            : "Du hast den Newsletter ausgewählt. Zur Bestätigung erhältst du eine separate E-Mail.")
        : (isTurkish
            ? "Yeni seminerleri ve eğitimleri kaçırmak istemiyor musun? Aşağıdaki düğmeye tıklayarak bültene açıkça abone olabilirsin."
            : "Du möchtest weitere Vorträge und Seminare nicht verpassen? Mit einem Klick auf den folgenden Button kannst du den Newsletter ausdrücklich abonnieren.");
    const newsletterButton = isTurkish ? "Bültene abone ol" : "Newsletter abonnieren";

    const textLines = [
        greeting,
        "",
        welcome,
        "",
        eventTitle,
        eventDetails,
        "",
        `Zoom: ${zoomUrl}`,
        "",
        keepLink,
        "",
        newsletterText,
    ];
    if (!newsletterConsent) textLines.push(newsletterOfferUrl);

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        replyTo: notificationRecipient,
        subject,
        text: textLines.join("\n"),
        html: `
            <div style="margin:0;background:#edf5f3;padding:28px 12px;font-family:Arial,sans-serif;color:#143b3d">
                <div style="max-width:640px;margin:0 auto;overflow:hidden;border-radius:26px;background:#fffaf2;box-shadow:0 16px 44px rgba(1,47,49,.16)">
                    <div style="background:#075f62;padding:34px 28px;text-align:center;color:#fff">
                        <div style="font-size:12px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#e5c75c">Spirit Healing</div>
                        <h1 style="margin:14px 0 0;font-size:30px;line-height:1.2">${escapeHtml(subject)}</h1>
                    </div>
                    <div style="padding:32px 28px;line-height:1.65">
                        <p style="margin:0 0 14px;font-size:18px">${escapeHtml(greeting)}</p>
                        <p style="margin:0 0 24px;font-size:16px">${escapeHtml(welcome)}</p>
                        <div style="border:1px solid #d9c066;border-radius:18px;background:#f8f1da;padding:20px">
                            <div style="font-size:21px;font-weight:700">${escapeHtml(eventTitle)}</div>
                            <div style="margin-top:8px;color:#416365">${escapeHtml(eventDetails)}</div>
                        </div>
                        <p style="margin:28px 0;text-align:center">
                            <a href="${escapeHtml(zoomUrl)}" style="display:inline-block;border-radius:999px;background:#d4af37;padding:14px 24px;color:#034f52;text-decoration:none;font-size:16px;font-weight:700">${escapeHtml(zoomButton)}</a>
                        </p>
                        <p style="margin:0 0 26px;text-align:center;font-size:14px;color:#557072">${escapeHtml(keepLink)}</p>
                        <div style="border-top:1px solid #d8e3df;padding-top:24px">
                            <p style="margin:0 0 16px">${escapeHtml(newsletterText)}</p>
                            ${newsletterConsent ? "" : `<p style="margin:0"><a href="${escapeHtml(newsletterOfferUrl)}" style="display:inline-block;border:1px solid #087478;border-radius:999px;padding:11px 18px;color:#075f62;text-decoration:none;font-weight:700">${escapeHtml(newsletterButton)}</a></p>`}
                        </div>
                        <p style="margin:28px 0 0;font-size:14px;color:#557072">Herzlich · Sevgiler<br><strong>Sabine &amp; Selcan</strong><br>Spirit Healing</p>
                    </div>
                </div>
            </div>
        `,
    });
};

export const sendEventNotification = async ({ id, eventKey, name, email, newsletterConsent }) => {
    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: notificationRecipient,
        replyTo: email,
        subject: "Neue Anmeldung zu einem Spirit-Healing-Vortrag",
        text: [
            `Neue Vortragsanmeldung #${id}`,
            "",
            `Veranstaltung: ${eventKey}`,
            `Name: ${name}`,
            `E-Mail: ${email}`,
            `Newsletter gewünscht: ${newsletterConsent ? "Ja – Bestätigung ausstehend" : "Nein"}`,
        ].join("\n"),
    });
};

const webinarEmail = async ({ name, email, slotLabel, watchUrl, reminder = false, onDemand = false, closesAt }) => {
    const { subject, headline, intro, accessLabel, button, note } = getWebinarEmailCopy({
        reminder, onDemand, slotLabel, closesAt,
    });

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        replyTo: notificationRecipient,
        subject,
        text: [
            `Hallo ${name},`,
            "",
            intro,
            "",
            accessLabel,
            "",
            watchUrl,
            "",
            note,
            "",
            "Von Herzen",
            "Sabine & Selcan",
            "Spirit Healing",
        ].join("\n"),
        html: `
            <div style="margin:0;background:#eaf3f1;padding:30px 12px;font-family:Arial,sans-serif;color:#163f41">
                <div style="max-width:640px;margin:0 auto;overflow:hidden;border-radius:28px;background:#fffaf2;box-shadow:0 16px 44px rgba(1,47,49,.16)">
                    <div style="background:linear-gradient(145deg,#054e51,#087478);padding:36px 28px;text-align:center;color:#fff">
                        <div style="font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#e8ca67">Spirit Healing</div>
                        <h1 style="margin:14px auto 0;max-width:520px;font-size:29px;line-height:1.22">${escapeHtml(headline)}</h1>
                    </div>
                    <div style="padding:34px 28px;line-height:1.65">
                        <p style="margin:0 0 14px;font-size:18px">Hallo ${escapeHtml(name)},</p>
                        <p style="margin:0 0 22px">${escapeHtml(intro)}</p>
                        <div style="border:1px solid #d8bd60;border-radius:18px;background:#f8f0d6;padding:20px;text-align:center">
                            <strong style="font-size:19px;color:#075f62">${escapeHtml(accessLabel)}</strong>
                        </div>
                        <p style="margin:28px 0;text-align:center">
                            <a href="${escapeHtml(watchUrl)}" style="display:inline-block;border-radius:999px;background:#d4af37;padding:14px 24px;color:#034f52;text-decoration:none;font-size:16px;font-weight:700">${escapeHtml(button)}</a>
                        </p>
                        <p style="margin:0;font-size:13px;color:#607779">${escapeHtml(note)}</p>
                        <p style="margin:24px 0 0;color:#557072">Von Herzen<br><strong>Sabine &amp; Selcan</strong><br>Spirit Healing</p>
                    </div>
                </div>
            </div>
        `,
    });
};

export const sendWebinarConfirmation = (details) => webinarEmail(details);
export const sendWebinarReminder = (details) => webinarEmail({ ...details, reminder: true });

export const sendNewsletterConfirmation = async ({ name, email, locale, confirmationUrl }) => {
    const isTurkish = locale === "tr";
    const subject = isTurkish
        ? "Spirit Healing bülten aboneliğini onayla"
        : "Newsletter-Anmeldung bei Spirit Healing bestätigen";
    const greeting = isTurkish ? `Merhaba ${name},` : `Hallo ${name},`;
    const intro = isTurkish
        ? "Seminerler, eğitimler ve yeni tarihler hakkında e-posta almak istediğini lütfen bir kez daha onayla."
        : "Bitte bestätige einmalig, dass du per E-Mail über neue Vorträge, Seminare und Termine informiert werden möchtest.";
    const button = isTurkish ? "Aboneliği onayla" : "Newsletter bestätigen";
    const ignore = isTurkish
        ? "Bu isteği sen göndermediysen e-postayı görmezden gelebilirsin."
        : "Falls du diese Anmeldung nicht selbst angefordert hast, kannst du diese E-Mail ignorieren.";

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        subject,
        text: `${greeting}\n\n${intro}\n\n${confirmationUrl}\n\n${ignore}`,
        html: `
            <div style="font-family:Arial,sans-serif;line-height:1.6;color:#143b3d;max-width:620px;margin:auto;padding:28px">
                <p>${escapeHtml(greeting)}</p>
                <p>${escapeHtml(intro)}</p>
                <p style="margin:28px 0">
                    <a href="${escapeHtml(confirmationUrl)}" style="display:inline-block;background:#D4AF37;color:#03573b;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:999px">${escapeHtml(button)}</a>
                </p>
                <p style="font-size:14px;color:#557072">${escapeHtml(ignore)}</p>
                <p style="font-size:14px;color:#557072">Spirit Healing · info@spirit-healing.tr</p>
            </div>
        `,
    });
};

export const sendOnboardingConfirmation = async ({ name, email, reference }) => {
    const subject = "Dein Startfragebogen ist bei uns angekommen";
    const greeting = `Hallo ${name},`;
    const intro = "vielen Dank, dass du dir die Zeit für deinen Startfragebogen genommen hast. Deine Antworten sind sicher bei uns angekommen und helfen uns, euer gemeinsames Startgespräch gut vorzubereiten.";
    const next = "Du musst jetzt nichts weiter tun. Sabine und Selcan schauen sich deine Angaben vor eurem Termin in Ruhe an.";

    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        replyTo: notificationRecipient,
        subject,
        text: [
            greeting,
            "",
            intro,
            "",
            next,
            "",
            `Deine Referenz: ${reference}`,
            "",
            "Von Herzen",
            "Sabine & Selcan",
            "Spirit Healing",
        ].join("\n"),
        html: `
            <div style="margin:0;background:#eaf3f1;padding:30px 12px;font-family:Arial,sans-serif;color:#163f41">
                <div style="max-width:640px;margin:0 auto;overflow:hidden;border-radius:28px;background:#fffaf2;box-shadow:0 16px 44px rgba(1,47,49,.16)">
                    <div style="background:linear-gradient(145deg,#054e51,#087478);padding:36px 28px;text-align:center;color:#fff">
                        <div style="font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#e8ca67">Spirit Healing</div>
                        <h1 style="margin:14px auto 0;max-width:520px;font-size:29px;line-height:1.22">Danke für dein Vertrauen</h1>
                    </div>
                    <div style="padding:34px 28px;line-height:1.65">
                        <p style="margin:0 0 14px;font-size:18px">${escapeHtml(greeting)}</p>
                        <p style="margin:0 0 15px">${escapeHtml(intro)}</p>
                        <p style="margin:0 0 24px">${escapeHtml(next)}</p>
                        <div style="border:1px solid #d8bd60;border-radius:18px;background:#f8f0d6;padding:18px">
                            <span style="font-size:13px;color:#6d5b20">Deine Referenz</span><br>
                            <strong style="font-size:18px;color:#075f62">${escapeHtml(reference)}</strong>
                        </div>
                        <p style="margin:26px 0 0;color:#557072">Von Herzen<br><strong>Sabine &amp; Selcan</strong><br>Spirit Healing</p>
                        <p style="margin:24px 0 0;border-top:1px solid #d8e3df;padding-top:18px;font-size:13px;color:#607779">Du erhältst diese E-Mail als Eingangsbestätigung für deinen Spirit-Healing-Startfragebogen.</p>
                    </div>
                </div>
            </div>
        `,
    });
};

export const sendOnboardingNotification = async ({ name, email, reference, stability, crisisContact }) => {
    const requiresAttention = stability !== "ja" || crisisContact !== "ja";
    const adminUrl = `${String(process.env.PUBLIC_BASE_URL || "https://www.spirit-healing.tr").replace(/\/$/u, "")}/admin`;
    await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: notificationRecipient,
        replyTo: email,
        subject: `${requiresAttention ? "Bitte prüfen: " : ""}Neuer Zepter-Startfragebogen von ${name}`,
        text: [
            `Neuer Startfragebogen: ${reference}`,
            "",
            `Name: ${name}`,
            `E-Mail: ${email}`,
            `Stabilität für den Gruppenprozess: ${stability}`,
            `Ansprechperson in einer Krise vorhanden: ${crisisContact}`,
            "",
            "Die vollständigen vertraulichen Antworten liegen ausschließlich im geschützten Admin-Bereich:",
            adminUrl,
        ].join("\n"),
    });
};
