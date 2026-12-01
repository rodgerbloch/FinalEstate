/**
 * Safely reads and parses a JSON response from `/api/*` routes.
 * Prevents raw `SyntaxError: Unexpected token '<', "<!doctype "...` errors
 * if an upstream proxy, timeout, or server restart returns an HTML page.
 */
export async function parseApiJsonResponse<T extends { error?: string }>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status}).`);
    }
    throw new Error(fallbackError);
  }

  const looksLikeHtml =
    trimmed.startsWith('<!') ||
    trimmed.toLowerCase().startsWith('<html') ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(
        'The AI service temporarily timed out or is restarting. Please wait a moment and try again.'
      );
    }
    throw new Error(
      'Received an unexpected page response instead of API data. Please refresh and try again.'
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status}).`);
    }
    throw new Error('Received an unreadable response from the server. Please try again.');
  }
}
