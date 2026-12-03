import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Bot from 'lucide-react-native/icons/bot';
import { STALE, useQuery } from '../../../shared/hooks/useQuery';
import { useTheme } from '../../../shared/theme';
import {
  Button,
  Card,
  ErrorState,
  IconBox,
  InlineError,
  ListSkeleton,
  Text,
} from '../../../shared/ui';
import { fetchAiConsentText, giveAiConsent } from '../data/ligeirinRepository';
import { splitLinks } from '../domain/chat';
import { ligeirinQueryKeys } from './queryKeys';

export function AiConsentCard({
  onAccepted,
  onDecline,
}: {
  onAccepted: () => void;
  onDecline: () => void;
}) {
  const { colors } = useTheme();
  const consentText = useQuery(
    ligeirinQueryKeys.consentText,
    fetchAiConsentText,
    { staleMs: STALE.catalog },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    if (!consentText.data) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await giveAiConsent(consentText.data.version);
      onAccepted();
    } catch {
      setError('Não deu pra ativar agora. Confere a internet e tenta de novo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding={20} style={styles.card}>
      <View style={styles.row}>
        <IconBox>
          <Bot size={22} color={colors.highlight} />
        </IconBox>
        <View style={styles.flex}>
          <Text variant="h3">Ativar o Seu Ligeirin</Text>
          <Text variant="small" tone="muted">
            Assistente com inteligência artificial
          </Text>
        </View>
      </View>
      {consentText.data ? (
        <Text variant="small">
          {splitLinks(consentText.data.text).map((part, index) =>
            part.url ? (
              <Text
                key={index}
                variant="small"
                tone="primary"
                accessibilityRole="link"
                onPress={() => Linking.openURL(part.url!).catch(() => {})}
              >
                {part.text}
              </Text>
            ) : (
              part.text
            ),
          )}
        </Text>
      ) : consentText.error ? (
        <ErrorState
          title="Não deu pra carregar o texto"
          onRetry={() => consentText.reload()}
        />
      ) : (
        <ListSkeleton rows={1} />
      )}
      {error ? <InlineError text={error} /> : null}
      <Button
        title="Aceitar e ativar"
        size="lg"
        fullWidth
        loading={saving}
        disabled={saving || !consentText.data}
        onPress={accept}
      />
      <Button
        title="Agora não"
        variant="ghost"
        fullWidth
        disabled={saving}
        onPress={onDecline}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
