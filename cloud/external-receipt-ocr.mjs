import {recognizeReimbursementVoucher} from './receipts.mjs';

export function createExternalReceiptOCR(provider) {
    return (bytes,mime,today) => recognizeReimbursementVoucher(bytes,mime,today,provider);
}
