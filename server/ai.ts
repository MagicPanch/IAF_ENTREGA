import { AppError, contacts } from './domain.ts';

export type Intent = { contactId: string | null; amount: string | null; currency: 'ARS' | 'IAF' | 'other' | null; question: string | null };
export type Interpret = (message: string) => Promise<Intent>;

const schema = {
  type: 'object',
  properties: {
    contactId: { enum: [...contacts.map(contact => contact.id), null] },
    amount: { type: ['string', 'null'] },
    currency: { enum: ['ARS', 'IAF', 'other', null] },
    question: { type: ['string', 'null'] },
  },
  required: ['contactId', 'amount', 'currency', 'question'],
  additionalProperties: false,
};

export function createInterpreter(options: { key?: string; model?: string; fetcher?: typeof fetch } = {}): Interpret {
  const { key, model = 'gpt-6-luna', fetcher = fetch } = options;
  return async message => {
    if (!key?.trim()) throw new AppError(503, 'Configurá OPENAI_API_KEY para usar el asistente. Podés seguir con el formulario.');
    let response: Response;
    try {
      response = await fetcher('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({
          model, store: false, max_output_tokens: 400,
          instructions: 'Extraé una sola transferencia del texto del usuario. Contactos de prueba: Sofía (sofia), Mateo (mateo), Valentina (valentina). Normalizá importe sin separador de miles, con punto decimal opcional. Identificá la moneda: ARS para pesos argentinos, IAF para el token de prueba, other para cualquier otra moneda explícita y null si se omite. Si falta un dato, hay más de una operación o la intención es ambigua, pedí aclaración breve en español y usá null en los datos dudosos. Nunca digas que una transferencia se realizó.',
          input: message,
          text: { format: { type: 'json_schema', name: 'transfer_intent', strict: true, schema } },
        }),
      });
    } catch {
      throw new AppError(502, 'No se pudo conectar con OpenAI. Probá nuevamente o usá el formulario.');
    }
    if (response.status === 429) {
      const error = (await response.json().catch(() => null))?.error;
      const code = error?.code;
      if (code === 'credit_balance_exhausted') {
        throw new AppError(429, 'El saldo de la API de OpenAI se agotó. Revisá Billing en OpenAI Platform.');
      }
      if (['organization_spend_limit_exceeded', 'project_spend_limit_exceeded', 'api_key_spend_limit_exceeded', 'organization_usage_limit_exceeded'].includes(code)) {
        throw new AppError(429, 'La API de OpenAI alcanzó un límite de gasto o de uso. Revisá los límites del proyecto y la organización.');
      }
      if (code === 'insufficient_quota' || error?.type === 'insufficient_quota') {
        throw new AppError(429, 'El proyecto de OpenAI no tiene cuota disponible. Revisá el saldo y la facturación de la API.');
      }
      if (code === 'rate_limit_exceeded' || code === 'slow_down' || error?.type === 'rate_limit_error') {
        throw new AppError(429, 'OpenAI alcanzó un límite temporal de solicitudes. Esperá un momento y volvé a intentar.');
      }
      throw new AppError(429, 'OpenAI rechazó la solicitud por cuota o frecuencia. Revisá el saldo y los límites de la API.');
    }
    if (!response.ok) throw new AppError(502, 'OpenAI no pudo responder (' + response.status + '). Revisá la clave, el modelo y el saldo de API.');
    try {
      const result = await response.json();
      const output = result.output?.flatMap((item: { content?: unknown[] }) => item.content ?? [])
        .find((item: { type?: string }) => item.type === 'output_text');
      const intent = JSON.parse(output.text);
      if ((intent.contactId !== null && !contacts.some(contact => contact.id === intent.contactId)) ||
          (intent.amount !== null && typeof intent.amount !== 'string') ||
          !['ARS', 'IAF', 'other', null].includes(intent.currency) ||
          (intent.question !== null && typeof intent.question !== 'string')) throw new Error('Invalid intent');
      return intent;
    } catch {
      throw new AppError(502, 'La IA devolvió una respuesta incompleta. Reformulá el pedido o usá el formulario.');
    }
  };
}
