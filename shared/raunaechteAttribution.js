const signupChannels = new Set([
    "instagram", "facebook", "whatsapp", "telegram", "tiktok", "youtube", "newsletter",
]);

export function raunaechteSignupSource(value) {
    if (typeof value !== "string" || value.length > 24) return null;
    const source = value.trim().toLowerCase();
    return signupChannels.has(source) ? source : null;
}

export function raunaechteSignupBody(fields, search) {
    const sources = new URLSearchParams(search).getAll("utm_source");
    const source = sources.length === 1 ? raunaechteSignupSource(sources[0]) : null;
    return {
        email: fields.get("email"),
        firstName: fields.get("firstName"),
        website: fields.get("website"),
        ...(source ? { source } : {}),
    };
}
