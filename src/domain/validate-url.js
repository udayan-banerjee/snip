const MAX_URL_LENGTH = 2048;

export function validateUrlInput(body) {
    if (!(typeof body === 'object' && body !== null))
        return { ok: false, errors: ['request body must be a JSON object']};
    if (body.url === undefined || body.url === null)
        return { ok: false, errors: ['url is required']};
    if (typeof body.url !== 'string')
        return { ok: false, errors: ['url must be a string']};
    const text = body.url.trim();
    if (text === '')
        return { ok: false, errors: ['url is required']};
    let parsed;
    try {
        parsed = new URL(text);
    }
    catch {
        return { ok: false, errors: ['url must be a valid URL']};
    }

    const errors = [];
    
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
        errors.push('url must start with http:// or https://');
    if (parsed.hostname === '')
        errors.push('hostname must not be empty');
    if (parsed.href.length > MAX_URL_LENGTH)
        errors.push(`url must be at most ${MAX_URL_LENGTH} characters`);

    if (errors.length === 0)
        return { ok: true, url: parsed.href};
    return { ok: false, errors};
}