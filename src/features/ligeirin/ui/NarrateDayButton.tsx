import FileText from 'lucide-react-native/icons/file-text';
import Square from 'lucide-react-native/icons/square';
import Volume2 from 'lucide-react-native/icons/volume-2';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { getState as getTrackerState } from '../../../core/device/location';
import {
  isSpeechAvailable,
  speak,
  stopSpeaking,
} from '../../../core/device/speech';
import { useTheme } from '../../../shared/theme';
import { Button, Card, Text } from '../../../shared/ui';
import { fetchTodaySummary } from '../../trip';
import { askLigeirin, withTimeout } from '../data/ligeirinRepository';
import { narrateDay, openTripKmToday } from '../domain/narration';
import { ReportReplyButton } from './ReportReplyButton';

type Phase = 'idle' | 'loading' | 'speaking';
type Written = 'no_voice' | 'speech_failed' | null;
type Narration = { text: string; turnId: string | null };

async function localNarration(): Promise<string> {
  const [summary, tracker] = await Promise.all([
    withTimeout(fetchTodaySummary()).catch(() => null),
    getTrackerState(),
  ]);
  return narrateDay({
    summary,
    openTripKm: openTripKmToday(tracker, Date.now()),
  });
}

async function dayNarration(): Promise<Narration> {
  const result = await askLigeirin({ kind: 'summary' });
  if (result.status === 'ok') {
    return { text: result.reply, turnId: result.turnId };
  }
  return { text: await localNarration(), turnId: null };
}

export function NarrateDayButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const [phase, setPhase] = useState<Phase>('idle');
  const [voice, setVoice] = useState<boolean | null>(null);
  const [narration, setNarration] = useState<Narration | null>(null);
  const [written, setWritten] = useState<Written>(null);
  const mounted = useRef(true);
  const speaking = useRef(false);

  useEffect(() => {
    mounted.current = true;
    isSpeechAvailable().then(available => {
      if (mounted.current) {
        setVoice(available);
      }
    });
    return () => {
      mounted.current = false;
      if (speaking.current) {
        stopSpeaking();
      }
    };
  }, []);

  const narrate = useCallback(async () => {
    setPhase('loading');
    setWritten(null);
    let next: Narration;
    try {
      next = await dayNarration();
    } catch {
      next = {
        text: narrateDay({ summary: null, openTripKm: null }),
        turnId: null,
      };
    }
    if (!mounted.current) {
      return;
    }
    setNarration(next);
    if (voice === false) {
      setWritten('no_voice');
      setPhase('idle');
      return;
    }
    speaking.current = true;
    setPhase('speaking');
    const result = await speak(next.text);
    speaking.current = false;
    if (!mounted.current) {
      return;
    }
    if (result === 'unavailable') {
      setVoice(false);
      setWritten('no_voice');
    } else if (result === 'failed') {
      setWritten('speech_failed');
    }
    setPhase('idle');
  }, [voice]);

  const halt = useCallback(() => {
    stopSpeaking();
  }, []);

  const noVoice = voice === false;
  const idleTitle = noVoice ? 'Ver o resumo do dia' : 'Ouvir o resumo do dia';

  return (
    <View style={[styles.root, style]}>
      {phase === 'speaking' ? (
        <Button
          title="Parar"
          variant="outline"
          size="lg"
          fullWidth
          accessibilityLabel="Parar a narração do resumo do dia"
          icon={<Square size={18} color={colors.foreground} />}
          onPress={halt}
        />
      ) : (
        // Label explícito: sem ele o Android mantinha o "Parar a narração..."
        // do botão anterior depois que a fala acabava.
        <Button
          title={idleTitle}
          accessibilityLabel={idleTitle}
          size="lg"
          fullWidth
          loading={phase === 'loading'}
          icon={
            noVoice ? (
              <FileText size={18} color={colors.primaryForeground} />
            ) : (
              <Volume2 size={18} color={colors.primaryForeground} />
            )
          }
          onPress={narrate}
        />
      )}
      {phase === 'loading' ? (
        <Text variant="caption" tone="muted" style={styles.center}>
          Seu Ligeirin está fazendo a conta…
        </Text>
      ) : null}
      {phase === 'speaking' ? (
        <Text variant="caption" tone="muted" style={styles.center}>
          Seu Ligeirin está falando.
        </Text>
      ) : null}
      {written && narration && phase === 'idle' ? (
        <Card padding={14} style={styles.card}>
          <Text variant="caption" tone="muted">
            {written === 'no_voice'
              ? 'Este aparelho não tem voz em português. O resumo vai escrito.'
              : 'Não deu para falar agora. O resumo vai escrito.'}
          </Text>
          <Text variant="body">{narration.text}</Text>
        </Card>
      ) : null}
      {narration?.turnId && phase === 'idle' ? (
        <View style={styles.ai}>
          <Text variant="tiny" tone="muted">
            Resumo gerado por IA. Os números vêm da sua jornada; na dúvida,
            confira na aba Entregas.
          </Text>
          <ReportReplyButton
            key={narration.turnId}
            turnId={narration.turnId}
            reply={narration.text}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  center: { textAlign: 'center' },
  card: { gap: 6 },
  ai: { gap: 2 },
});
