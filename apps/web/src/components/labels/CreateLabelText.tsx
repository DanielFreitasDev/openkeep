import { useTranslation } from 'react-i18next';
import addSvg from '../../assets/icons/add.svg?raw';
import { Icon } from '../Icon.js';

/**
 * The inside of the row that makes a label of what was typed: a plus and
 * `Create "name"`, or why there cannot be another label (Keep's words).
 */
export function CreateLabelText({ name, full }: { name: string; full: boolean }) {
  const { t } = useTranslation('labels');
  if (full) return <span className="italic leading-[17px]">{t('limitReached')}</span>;
  const [before, after] = t('createNamed', { name: '\n' }).split('\n');
  return (
    <>
      <Icon svg={addSvg} size={18} className="flex-none text-(--k-glyph) opacity-54" />
      <span className="ml-[7px] max-w-[160px] break-words pt-0.5">
        {before}
        <b className="break-all font-bold">{name}</b>
        {after}
      </span>
    </>
  );
}
