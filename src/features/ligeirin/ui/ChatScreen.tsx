import { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import Bot from 'lucide-react-native/icons/bot';
import Hand from 'lucide-react-native/icons/hand';
import Info from 'lucide-react-native/icons/info';
import SendHorizontal from 'lucide-react-native/icons/send-horizontal';
import type { ScreenProps } from '../../../app/navigation';
import { LEITURA_FOTO_ATIVA } from '../../../core/config/flags';
import { Screen } from '../../../shared/layout';
import { useQuery } from '../../../shared/hooks/useQuery';
import { alpha, palette, useTheme } from '../../../shared/theme';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconBox,
  InlineError,
  ListSkeleton,
  Text,
  useDialog,
} from '../../../shared/ui';
import { useSession } from '../../auth';
import {
  askLigeirin,
  hasAiConsent,
  revokeAiConsent,
} from '../data/ligeirinRepository';
import {
  CHAT_FAILURE_TEXT,
  MAX_MESSAGE_LENGTH,
  normalizeMessage,
  type ChatMessage,
} from '../domain/chat';
import type { LigeirinFailure, LigeirinRequest } from '../domain/types';
import { AiConsentCard } from './AiConsentCard';
import { hasSeenIntro } from './introStorage';
import { NarrateDayButton } from './NarrateDayButton';
import { ligeirinQueryKeys } from './queryKeys';
import { ReportReplyButton } from './ReportReplyButton';
import { useIsMoving } from './useIsMoving';

const SOS_BUTTON_SPACE = 96;
const SUMMARY_PROMPT = 'Como foi meu dia?';
const RETRYABLE: LigeirinFailure[] = ['offline'];

async function shouldShowIntro(userId: string): Promise<boolean> {
  try {
    return !(await hasSeenIntro(userId));
  } catch {
    return false;
  }
}

function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () =>
      setVisible(true),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

export function ChatScreen({ navigation }: ScreenProps<'LigeirinChat'>) {
  const { user, leaveGuestMode } = useSession();
  const userId = user?.id ?? null;
  const consent = useQuery(
    userId ? ligeirinQueryKeys.consent(userId) : null,
    hasAiConsent,
  );
  const [consentOverride, setConsentOverride] = useState<boolean | null>(null);
  const introChecked = useRef(false);

  // A apresentação é por conta (introStorage). Sem conta não há o que marcar:
  // a tela pede para entrar e a apresentação vem depois, antes do
  // consentimento, que também é por conta.
  useEffect(() => {
    if (introChecked.current || !userId) {
      return;
    }
    introChecked.current = true;
    let active = true;
    shouldShowIntro(userId).then(show => {
      if (active && show) {
        navigation.navigate('LigeirinIntro');
      }
    });
    return () => {
      active = false;
    };
  }, [navigation, userId]);

  function changeConsent(value: boolean) {
    setConsentOverride(value);
    consent.reload(true);
  }

  if (!userId) {
    return (
      <Screen>
        <EmptyState
          icon={Bot}
          title="Seu Ligeirin"
          description="Entra na sua conta pra conversar com o Ligeirin sobre seus km, gastos e ganhos."
          action={<Button title="Entrar" onPress={leaveGuestMode} />}
        />
      </Screen>
    );
  }

  const consented = consentOverride ?? consent.data;

  if (consented === undefined) {
    return (
      <Screen>
        {consent.error ? (
          <ErrorState onRetry={() => consent.reload()} />
        ) : (
          <ListSkeleton />
        )}
      </Screen>
    );
  }

  if (!consented) {
    return (
      <Screen>
        <AiConsentCard
          onAccepted={() => changeConsent(true)}
          onDecline={() => navigation.goBack()}
        />
      </Screen>
    );
  }

  return <Conversation onConsentLost={() => changeConsent(false)} />;
}

function Conversation({ onConsentLost }: { onConsentLost: () => void }) {
  const { colors, radius, layout } = useTheme();
  const { signOut } = useSession();
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const dialog = useDialog();
  const moving = useIsMoving();
  const keyboardVisible = useKeyboardVisible();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const nextId = useRef(0);
  const mounted = useRef(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<LigeirinFailure | null>(null);
  const [lastRequest, setLastRequest] = useState<LigeirinRequest | null>(null);
  const [revoking, setRevoking] = useState(false);
  // Altura da conversa (abaixo do header); começa igual à tela, offset zero.
  const [areaHeight, setAreaHeight] = useState(frame.height);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function append(message: Omit<ChatMessage, 'id'>) {
    nextId.current += 1;
    const id = String(nextId.current);
    setMessages(current => [...current, { ...message, id }]);
  }

  async function ask(request: LigeirinRequest) {
    setPending(true);
    setFailure(null);
    setLastRequest(request);
    const result = await askLigeirin(request);
    if (!mounted.current) {
      return;
    }
    setPending(false);
    if (result.status === 'ok') {
      setLastRequest(null);
      append({ author: 'ligeirin', text: result.reply, turnId: result.turnId });
      return;
    }
    if (result.status === 'no_consent') {
      onConsentLost();
      return;
    }
    setFailure(result.status);
  }

  function sendDraft() {
    const message = normalizeMessage(draft);
    if (message === null || pending) {
      return;
    }
    setDraft('');
    append({ author: 'user', text: message, turnId: null });
    ask({ kind: 'chat', message });
  }

  function askSummary() {
    if (pending) {
      return;
    }
    append({ author: 'user', text: SUMMARY_PROMPT, turnId: null });
    ask({ kind: 'summary' });
  }

  async function revoke() {
    setRevoking(true);
    try {
      await revokeAiConsent();
      onConsentLost();
    } catch {
      if (mounted.current) {
        setRevoking(false);
      }
      dialog(
        'Não deu pra desligar agora',
        'Confere a internet e tenta de novo.',
      );
    }
  }

  function confirmRevoke() {
    dialog(
      'Desligar o Seu Ligeirin?',
      // Com a leitura de foto desligada (flags.ts), não fala em foto.
      LEITURA_FOTO_ATIVA
        ? 'O Ligeirin para de receber os resumos dos seus números e de ler suas fotos. Dá pra ativar de novo quando quiser.'
        : 'O Ligeirin para de receber os resumos dos seus números. Dá pra ativar de novo quando quiser.',
      [
        { text: 'Desligar', style: 'destructive', onPress: revoke },
        { text: 'Cancelar', style: 'cancel' },
      ],
    );
  }

  const canSend = !pending && normalizeMessage(draft) !== null;
  const bottomSpace = keyboardVisible ? 12 : insets.bottom + SOS_BUTTON_SPACE;

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.background }]}
      behavior="padding"
      // O KeyboardAvoidingView compara a própria altura com o topo do teclado
      // na tela, mas não sabe o que tem acima dele (header e, no edge-to-edge,
      // a status bar). O offset é esse espaço. No Android edge-to-edge o
      // adjustResize não encolhe mais a janela: com offset 0 o campo ficava
      // atrás do teclado. Se a janela encolher (sem edge-to-edge), a conta
      // dá zero de padding, sem empurrar duas vezes.
      keyboardVerticalOffset={frame.height - areaHeight}
      onLayout={event => setAreaHeight(event.nativeEvent.layout.height)}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() =>
          scrollRef.current?.scrollToEnd({ animated: true })
        }
        contentContainerStyle={[
          styles.scroll,
          { paddingHorizontal: layout.screenPadding },
        ]}
      >
        <View style={[styles.content, { maxWidth: layout.maxWidth }]}>
          <View
            accessibilityRole="text"
            style={[
              styles.disclosure,
              {
                borderRadius: radius.md,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
          >
            <Info size={16} color={colors.mutedForeground} />
            <Text variant="caption" tone="muted" style={styles.flex}>
              Respostas geradas por inteligência artificial. Podem errar:
              confere os números no resumo da jornada.
            </Text>
          </View>

          <NarrateDayButton />

          {messages.length === 0 ? (
            <View style={styles.hint}>
              <IconBox size={48}>
                <Bot size={24} color={colors.highlight} />
              </IconBox>
              <Text variant="title">Fala, rapaz.</Text>
              <Text variant="small" tone="muted" style={styles.center}>
                Pergunta sobre seus km, gastos, ganhos e abastecimentos. O
                Ligeirin só sabe o que está nos seus números do CORRE.
              </Text>
            </View>
          ) : null}

          {messages.map(message =>
            message.author === 'user' ? (
              <View
                key={message.id}
                style={[
                  styles.bubble,
                  styles.userBubble,
                  {
                    borderRadius: radius.xl,
                    backgroundColor: alpha(palette.green, 0.25),
                  },
                ]}
              >
                <Text variant="body">{message.text}</Text>
              </View>
            ) : (
              <View key={message.id} style={styles.ligeirinItem}>
                <View
                  style={[
                    styles.bubble,
                    {
                      borderRadius: radius.xl,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                    },
                  ]}
                >
                  <Text variant="tiny" tone="highlight">
                    Seu Ligeirin · resposta de IA
                  </Text>
                  <Text variant="body">{message.text}</Text>
                </View>
                {message.turnId ? (
                  <ReportReplyButton
                    turnId={message.turnId}
                    reply={message.text}
                  />
                ) : null}
              </View>
            ),
          )}

          {pending ? (
            <View style={styles.thinking} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.highlight} />
              <Text variant="small" tone="muted">
                Ligeirin está pensando…
              </Text>
            </View>
          ) : null}

          {failure ? (
            <View style={styles.failure}>
              <InlineError text={CHAT_FAILURE_TEXT[failure]} />
              {failure === 'unauthenticated' ? (
                <Button
                  title="Entrar de novo"
                  variant="outline"
                  onPress={() =>
                    signOut().catch(() =>
                      dialog(
                        'Não deu pra sair agora',
                        'Confere a internet e tenta de novo.',
                      ),
                    )
                  }
                />
              ) : RETRYABLE.includes(failure) && lastRequest ? (
                <Button
                  title="Tentar de novo"
                  variant="outline"
                  onPress={() => ask(lastRequest)}
                />
              ) : null}
            </View>
          ) : null}

          <Button
            title="Desligar o Seu Ligeirin"
            variant="ghost"
            size="sm"
            loading={revoking}
            disabled={revoking || pending}
            onPress={confirmRevoke}
          />
        </View>
      </ScrollView>

      <View
        style={[
          styles.composer,
          {
            paddingBottom: bottomSpace,
            paddingHorizontal: layout.screenPadding,
            borderColor: colors.border,
            backgroundColor: colors.background,
          },
        ]}
      >
        <View style={[styles.content, { maxWidth: layout.maxWidth }]}>
          {moving ? (
            <Card style={styles.stopped}>
              <Hand size={20} color={colors.warning} />
              <View style={styles.flex}>
                <Text variant="title">Pare a moto para conversar</Text>
                <Text variant="small" tone="muted">
                  Andando, o Ligeirin só fala. Usa o botão de ouvir o resumo.
                </Text>
              </View>
            </Card>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={pending}
                onPress={askSummary}
                style={[
                  styles.quick,
                  { borderRadius: radius.full, borderColor: colors.border },
                  pending && styles.dimmed,
                ]}
              >
                <Text variant="caption" tone="highlight">
                  {SUMMARY_PROMPT}
                </Text>
              </Pressable>
              <View style={styles.inputRow}>
                <TextInput
                  accessibilityLabel="Mensagem para o Ligeirin"
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Escreve sua pergunta"
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.highlight}
                  maxLength={MAX_MESSAGE_LENGTH}
                  multiline
                  style={[
                    styles.input,
                    {
                      borderRadius: radius.md,
                      borderColor: colors.input,
                      backgroundColor: colors.card,
                      color: colors.foreground,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Enviar"
                  accessibilityState={{ disabled: !canSend }}
                  disabled={!canSend}
                  onPress={sendDraft}
                  style={[
                    styles.send,
                    {
                      borderRadius: radius.md,
                      backgroundColor: colors.primary,
                    },
                    !canSend && styles.dimmed,
                  ]}
                >
                  <SendHorizontal size={20} color={colors.primaryForeground} />
                </Pressable>
              </View>
              <Text variant="tiny" tone="muted" style={styles.counter}>
                {`${draft.length}/${MAX_MESSAGE_LENGTH}`}
              </Text>
            </>
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { paddingTop: 16, paddingBottom: 16 },
  content: { width: '100%', alignSelf: 'center', gap: 12 },
  center: { textAlign: 'center' },
  disclosure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    padding: 10,
  },
  hint: { alignItems: 'center', gap: 6, paddingVertical: 16 },
  bubble: {
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  userBubble: { alignSelf: 'flex-end' },
  ligeirinItem: { alignSelf: 'flex-start', gap: 2, maxWidth: '100%' },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  failure: { gap: 8 },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  stopped: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  quick: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  send: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counter: { alignSelf: 'flex-end' },
  dimmed: { opacity: 0.5 },
});
