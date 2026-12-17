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
