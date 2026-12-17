import { AppError, contacts } from './domain.ts';

export type Intent = { contactId: string | null; amount: string | null; currency: 'ARS' | 'IAF' | 'other' | null; question: string | null };
export type Interpret = (message: string) => Promise<Intent>;
type InterpreterOptions = { key?: string; model?: string; fetcher?: typeof fetch };

const contactIds = contacts.map(contact => contact.id);
const currencies = ['ARS', 'IAF', 'other'];
const schema = {
  type: 'object',
  properties: {
    contactId: { enum: [...contactIds, null] },
    amount: { type: ['string', 'null'] },
    currency: { enum: [...currencies, null] },
    question: { type: ['string', 'null'] },
  },
  required: ['contactId', 'amount', 'currency', 'question'],
  additionalProperties: false,
};

const instructions = 'Extraé una sola transferencia del texto del usuario. Contactos de prueba: Sofía (sofia), Mateo (mateo), Valentina (valentina). Normalizá importe sin separador de miles, con punto decimal opcional. Identificá la moneda: ARS para pesos argentinos, IAF para el token de prueba, other para cualquier otra moneda explícita y null si se omite. Si falta un dato, hay más de una operación o la intención es ambigua, pedí aclaración breve en español y usá null en los datos dudosos. Nunca digas que una transferencia se realizó.';

function parseIntent(output: string): Intent {
  const intent = JSON.parse(output);
  if (!intent ||
      (intent.contactId !== null && !contactIds.includes(intent.contactId)) ||
      (intent.amount !== null && typeof intent.amount !== 'string') ||
      (intent.currency !== null && !currencies.includes(intent.currency)) ||
      (intent.question !== null && typeof intent.question !== 'string')) {
    throw new Error('Invalid intent');
  }
  return { contactId: intent.contactId, amount: intent.amount, currency: intent.currency, question: intent.question };
}

export function createInterpreter(options: InterpreterOptions = {}): Interpret {
  const { key, model = 'gpt-6-luna', fetcher = fetch } = options;
  return async message => {
    if (!key?.trim()) throw new AppError(503, 'Configurá GEMINI_API_KEY u OPENAI_API_KEY para usar el asistente. Podés seguir con el formulario.');
    let response: Response;
    try {
      response = await fetcher('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({
          model, store: false, max_output_tokens: 400,
          instructions,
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
      return parseIntent(output.text);
    } catch {
      throw new AppError(502, 'La IA devolvió una respuesta incompleta. Reformulá el pedido o usá el formulario.');
    }
  };
}

function nullableEnum(values: readonly string[]) {
  return { anyOf: [{ type: 'string', enum: values }, { type: 'null' }] };
}

const geminiSchema = {
  ...schema,
  properties: {
    ...schema.properties,
    contactId: nullableEnum(contactIds),
    currency: nullableEnum(currencies),
  },
};

export function createGeminiInterpreter({ key, model = 'gemini-3.5-flash-lite', fetcher = fetch }: InterpreterOptions): Interpret {
  return async message => {
    if (!key?.trim()) throw new AppError(503, 'Configurá GEMINI_API_KEY para usar Gemini.');
    let response: Response;
    try {
      response = await fetcher('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
        signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({
          model, store: false, system_instruction: instructions, input: message,
          generation_config: { thinking_level: 'low', max_output_tokens: 512 },
          response_format: { type: 'text', mime_type: 'application/json', schema: geminiSchema },
        }),
      });
    } catch {
      throw new AppError(502, 'No se pudo conectar con Gemini. Probá nuevamente o usá el formulario.');
    }
    if (response.status === 429) throw new AppError(429, 'Gemini alcanzó un límite de cuota. Revisá el uso del proyecto en Google AI Studio.');
    if (!response.ok) throw new AppError(502, 'Gemini no pudo responder (' + response.status + '). Revisá la clave, el proyecto y el modelo en Google AI Studio.');
    try {
      const result = await response.json();
      const step = result.steps?.findLast((item: { type?: string }) => item.type === 'model_output');
      const text = step.content.filter((item: { type?: string }) => item.type === 'text')
        .map((item: { text: string }) => item.text).join('');
      return parseIntent(text);
    } catch {
      throw new AppError(502, 'Gemini devolvió una respuesta incompleta. Reformulá el pedido o usá el formulario.');
    }
  };
}
