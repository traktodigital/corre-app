import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import ScanText from 'lucide-react-native/icons/scan-text';
import type { RootNav } from '../../../app/navigation';
import { useTheme } from '../../../shared/theme';
import { Button, Text } from '../../../shared/ui';
import { readPhoto } from '../data/ligeirinRepository';
import { PHOTO_FAILURE_TEXT } from '../domain/chat';
import type { PhotoFailure, PhotoKind, PhotoSuggestion } from '../domain/types';
import { LEITURA_FOTO_ATIVA } from '../../../core/config/flags';

type ReadState =
  | { status: 'idle' }
  | { status: 'reading' }
  | { status: 'done'; filled: number }
  | { status: 'failed'; failure: PhotoFailure | 'upload' };

const UPLOAD_FAILURE_TEXT =
  'Não deu pra enviar a foto. Confere a internet e tenta de novo.';

function doneText(filled: number): string {
  if (filled === 0) {
    return 'O Ligeirin leu a foto, mas os campos já estavam preenchidos. Nada mudou.';
  }
  return filled === 1
    ? 'O Ligeirin sugeriu 1 campo. Confere antes de salvar.'
    : `O Ligeirin sugeriu ${filled} campos. Confere antes de salvar.`;
}

export function ReadPhotoButton(
  props: Parameters<typeof ActiveReadPhotoButton>[0],
) {
  return LEITURA_FOTO_ATIVA ? <ActiveReadPhotoButton {...props} /> : null;
}

function ActiveReadPhotoButton({
  kind,
  upload,
  onSuggestion,
  disabled,
}: {
  kind: PhotoKind;
  upload: () => Promise<string>;
  onSuggestion: (suggestion: PhotoSuggestion) => number;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const navigation = useNavigation<RootNav>();
  const [state, setState] = useState<ReadState>({ status: 'idle' });
  const onSuggestionRef = useRef(onSuggestion);
  onSuggestionRef.current = onSuggestion;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function read() {
    setState({ status: 'reading' });
    let path: string;
    try {
      path = await upload();
    } catch {
      setState({ status: 'failed', failure: 'upload' });
      return;
    }
    if (!mounted.current) {
      return;
    }
    const result = await readPhoto(kind, path);
    if (!mounted.current) {
      return;
    }
    if (result.status === 'ok') {
      setState({
        status: 'done',
        filled: onSuggestionRef.current(result.suggestion),
      });
      return;
    }
    setState({ status: 'failed', failure: result.status });
  }

  return (
    <View style={styles.wrap}>
      <Button
        title={
          state.status === 'done' ? 'Ler de novo' : 'Ler foto com o Ligeirin'
        }
        size="sm"
        variant="outline"
        icon={<ScanText size={16} color={colors.foreground} />}
        loading={state.status === 'reading'}
        disabled={disabled || state.status === 'reading'}
        onPress={read}
      />
      {state.status === 'reading' ? (
        <Text variant="small" tone="muted">
          Lendo a foto…
        </Text>
      ) : null}
      {state.status === 'done' ? (
        <Text variant="small" tone="warning">
          {doneText(state.filled)}
        </Text>
      ) : null}
      {state.status === 'failed' ? (
        <Text variant="small" tone="danger">
          {state.failure === 'upload'
            ? UPLOAD_FAILURE_TEXT
            : PHOTO_FAILURE_TEXT[state.failure]}
        </Text>
      ) : null}
      {state.status === 'failed' && state.failure === 'no_consent' ? (
        <Button
          title="Ativar o Seu Ligeirin"
          size="sm"
          variant="ghost"
          onPress={() => navigation.navigate('LigeirinChat')}
        />
      ) : null}
      <Text variant="tiny" tone="muted">
        Leitura feita por inteligência artificial. Pode errar.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
});
