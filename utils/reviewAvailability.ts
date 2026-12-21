/** Temporary review scope. Keep Builder available for authoring, but do not
 * expose generation flows that still charge the retired local credit ledger.
 * Remove this gate only after every route uses moderated Creem wallet debits.
 */
export const CREEM_REVIEW_ONLY_VIDEO_EDIT = false;
