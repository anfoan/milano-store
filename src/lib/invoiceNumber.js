import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';

const COUNTER_PATH = ['settings', 'counters'];

const INVOICE_SEQUENCES = {
    store: { field: 'storeInvoiceSequence', initial: 199100 },
    pos: { field: 'posInvoiceSequence', initial: 144100 },
    external: { field: 'externalInvoiceSequence', initial: 188100 },
};

/**
 * Atomically reserves the next invoice number for one source.
 * Existing invoice/order IDs are never changed.
 */
export const getNextInvoiceNumber = async (db, source = 'store') => {
    const sequence = INVOICE_SEQUENCES[source] || INVOICE_SEQUENCES.store;
    const counterRef = doc(db, ...COUNTER_PATH);
    return runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(counterRef);
        const current = snapshot.exists()
            ? Number(snapshot.data()?.[sequence.field] || sequence.initial)
            : sequence.initial;
        const next = current + 1;
        transaction.set(counterRef, {
            [sequence.field]: next,
            updatedAt: serverTimestamp()
        }, { merge: true });
        return String(next).padStart(6, '0');
    });
};
