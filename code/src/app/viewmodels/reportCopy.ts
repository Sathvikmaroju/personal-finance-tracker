/** Copy that a report view model and a shared report component both show. */
import { paise } from '../../domain/money';
import { formatMoneyRow } from '../format/money';

/** NC4-4. The zero comes from the money formatter (boundary 5). */
export const NO_PERCENTAGES = `Percentages are not shown, because categorised spending in this period is ${formatMoneyRow(paise(0), 'none')} or less.`;
