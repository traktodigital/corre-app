import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Flag from 'lucide-react-native/icons/flag';
import { useTheme } from '../../../shared/theme';
import { Text, useDialog } from '../../../shared/ui';
import { REPORT_REASONS, type ReportReason } from '../domain/chat';
import { reportReply } from '../data/ligeirinRepository';

type ReportState = 'idle' | 'sending' | 'sent';

export function ReportReplyButton({
  turnId,
  reply,
}: {
  turnId: string;
  reply: string;
}) {
  const { colors } = useTheme();
  const dialog = useDialog();
  const [state, setState] = useState<ReportState>('idle');

  async function send(reason: ReportReason) {
    setState('sending');
    try {
      await reportReply(turnId, reply, reason);
      setState('sent');
      dialog(
        'Denúncia enviada',
        'Obrigado. A equipe do CORRE vai revisar essa resposta.',
      );
    } catch {
      setState('idle');
      dialog(
        'Não deu pra enviar',
        'Confere a internet e tenta de novo. A resposta continua aqui.',
      );
    }
  }

  function confirm(reason: ReportReason, label: string) {
    dialog(
      'Enviar denúncia?',
      `Motivo: ${label}. A resposta do Ligeirin vai para a equipe do CORRE revisar.`,
      [
        { text: 'Enviar denúncia', onPress: () => send(reason) },
        { text: 'Cancelar', style: 'cancel' },
      ],
    );
  }

  function open() {
    dialog('Denunciar resposta', 'Qual o problema dessa resposta?', [
      ...REPORT_REASONS.map(({ reason, label }) => ({
        text: label,
        onPress: () => confirm(reason, label),
      })),
      { text: 'Cancelar', style: 'cancel' as const },
    ]);
  }

  const sent = state === 'sent';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={sent ? 'Resposta denunciada' : 'Denunciar resposta'}
      accessibilityState={{ disabled: state !== 'idle' }}
      disabled={state !== 'idle'}
      hitSlop={8}
      onPress={open}
      style={styles.button}
    >
      <Flag size={12} color={colors.mutedForeground} />
      <Text variant="tiny" tone="muted">
        {sent
          ? 'Denunciada'
          : state === 'sending'
          ? 'Enviando…'
          : 'Denunciar resposta'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
});
