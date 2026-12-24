import { useTranslation } from 'react-i18next';
import personAddSvg from '../../assets/icons/person-add.svg?raw';
import { useSharingOff } from '../../hooks/use-sharing-off.js';
import { cardButtonClass, IconButton } from '../IconButton.js';

/** Keep's Collaborator button in the toolbar of a card, an open note or the composer. */
export function CollaboratorButton({
  ref,
  onOpen,
  gap,
}: {
  /** Where the Collaborators box gives the focus back to. */
  ref?: React.Ref<HTMLButtonElement>;
  onOpen: () => void;
  gap: string;
}) {
  const { t } = useTranslation('sharing');
  const sharing = useSharingOff();
  return (
    <IconButton
      ref={ref}
      svg={personAddSvg}
      label={t('collaborator')}
      size={34}
      iconSize={18}
      bare
      aria-disabled={sharing.off || undefined}
      // Keep says what it is once the box has given it the focus back.
      data-tooltip-on-focus={ref ? 'rest' : undefined}
      className={`${cardButtonClass} ${gap} ${sharing.off ? 'cursor-not-allowed! bg-transparent! opacity-25!' : ''}`}
      onClick={sharing.off ? sharing.explain : onOpen}
    />
  );
}
