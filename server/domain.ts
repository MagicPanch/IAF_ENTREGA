export class AppError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const contacts = [
  { id: 'sofia', name: 'Sofía', address: '0x0000000000000000000000000000000000000101' },
  { id: 'mateo', name: 'Mateo', address: '0x0000000000000000000000000000000000000102' },
  { id: 'valentina', name: 'Valentina', address: '0x0000000000000000000000000000000000000103' },
] as const;

export function contactFor(id: unknown) {
  const contact = contacts.find(candidate => candidate.id === id);
  if (!contact) throw new AppError(400, 'Elegí un destinatario de la agenda.');
  return contact;
}

export function amountInUnits(amount: unknown): number {
  if (typeof amount !== 'string' || !/^\d{1,7}(?:[.,]\d{1,2})?$/.test(amount.trim())) {
    throw new AppError(400, 'Ingresá un importe positivo con hasta dos decimales.');
  }
  const [whole, fraction = ''] = amount.trim().split(/[.,]/);
  const units = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (units === 0) throw new AppError(400, 'El importe tiene que ser mayor que cero.');
  return units;
}

export function assertBalance(amount: number, balance: number) {
  if (amount > balance) throw new AppError(409, 'Saldo insuficiente.');
}
