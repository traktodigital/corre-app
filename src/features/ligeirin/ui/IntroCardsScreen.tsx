import type { LucideIcon } from 'lucide-react-native';
import Camera from 'lucide-react-native/icons/camera';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import CircleParking from 'lucide-react-native/icons/circle-parking';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import Square from 'lucide-react-native/icons/square';
import UserRound from 'lucide-react-native/icons/user-round';
import Volume2 from 'lucide-react-native/icons/volume-2';
import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LEITURA_FOTO_ATIVA } from '../../../core/config/flags';
import {
  isSpeechAvailable,
  speak,
  stopSpeaking,
} from '../../../core/device/speech';
import { alpha, useTheme } from '../../../shared/theme';
import { Button, Text } from '../../../shared/ui';
import { useSession } from '../../auth';
import { markIntroSeen } from './introStorage';

type IntroCard = {
  key: string;
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  body: string;
};

const CARDS: IntroCard[] = [
  {
    key: 'who',
    icon: UserRound,
    eyebrow: 'Seu copiloto',
    title: 'Este é o Seu Ligeirin',
    body: 'Veterano da entrega, ele faz a conta do seu dia e fala direto: número primeiro, sem enrolação. Quem calcula é o CORRE; ele só conta pra você. Ele usa inteligência artificial e pode errar, então na dúvida confira.',
  },
  {
    key: 'voice',
    icon: Volume2,
    eyebrow: 'Resumo em voz',
    title: 'O dia contado em voz alta',
    body: 'Quanto rodou, quanto gastou de combustível, quanto fez e quanto sobrou. Dá pra ouvir de capacete, sem olhar a tela. Sem internet, o próprio aparelho lê o resumo.',
  },
  {
    key: 'photo',
    icon: Camera,
    eyebrow: 'Foto que vira número',
    title: 'Painel, cupom e comprovante',
    body: 'Tire a foto do painel, do cupom do posto ou do comprovante do app. Ele lê os números e preenche os campos. Você confere e corrige antes de salvar.',
  },
  {
    key: 'safety',
    icon: CircleParking,
    eyebrow: 'Segurança primeiro',
    title: 'Conversa só com a moto parada',
    body: 'Com a moto andando, o Ligeirin só fala e não pede nada na tela. Pergunta e conversa esperam você parar.',
  },
  {
    key: 'data',
    icon: ShieldCheck,
    eyebrow: 'Seus dados',
    title: 'Só os números da jornada',
    // Com a leitura de foto desligada (flags.ts), não fala em foto.
    body: LEITURA_FOTO_ATIVA
      ? 'Para a inteligência artificial vão só os números do seu dia. Nome, CPF, telefone, placa e localização não vão. A foto só vai para a inteligência artificial quando você pede a leitura. Você pode revogar essa permissão quando quiser.'
      : 'Para a inteligência artificial vão só os números do seu dia. Nome, CPF, telefone, placa e localização não vão. Você pode revogar essa permissão quando quiser.',
  },
  // Com a leitura de foto desligada (flags.ts), o card dela não aparece.
].filter(item => LEITURA_FOTO_ATIVA || item.key !== 'photo');

type Navigation = { canGoBack: () => boolean; goBack: () => void };

export function IntroCardsScreen({
  navigation,
  onFinish,
}: {
  navigation?: Navigation;
  onFinish?: () => void;
}) {
  const { colors, radius, layout } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);
  const [voice, setVoice] = useState(false);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const mounted = useRef(true);
  const speakingRef = useRef<string | null>(null);

  const card = CARDS[index];
  const isLast = index === CARDS.length - 1;
  const Icon = card.icon;

  useEffect(() => {
    mounted.current = true;
    isSpeechAvailable().then(available => {
      if (mounted.current) {
        setVoice(available);
      }
    });
    return () => {
      mounted.current = false;
      if (speakingRef.current) {
        stopSpeaking();
      }
    };
  }, []);

  const silence = useCallback(() => {
    if (speakingRef.current) {
      speakingRef.current = null;
      setSpeakingKey(null);
      stopSpeaking();
    }
  }, []);

  const listen = useCallback(async () => {
    if (speakingRef.current === card.key) {
      silence();
      return;
    }
    speakingRef.current = card.key;
    setSpeakingKey(card.key);
    const result = await speak(`${card.title}. ${card.body}`);
    if (!mounted.current) {
      return;
    }
    if (result === 'unavailable') {
      setVoice(false);
    }
    if (speakingRef.current === card.key) {
      speakingRef.current = null;
      setSpeakingKey(null);
    }
  }, [card, silence]);

  const goTo = useCallback(
    (next: number) => {
      silence();
      // O ScrollView é o mesmo para todos os cards: sem isso o próximo card
      // abria na rolagem do anterior, com a ilustração cortada.
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      setIndex(Math.max(0, Math.min(CARDS.length - 1, next)));
    },
    [silence],
  );

  const finish = useCallback(async () => {
    if (finishing) {
      return;
    }
    setFinishing(true);
    silence();
    if (userId) {
      await markIntroSeen(userId);
    }
    if (!mounted.current) {
      return;
    }
    setFinishing(false);
    if (onFinish) {
      onFinish();
    } else if (navigation?.canGoBack()) {
      navigation.goBack();
    }
  }, [finishing, navigation, onFinish, silence, userId]);

  const isSpeaking = speakingKey === card.key;

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 16,
        },
      ]}
    >
      <View
        style={[
          styles.topBar,
          {
            paddingHorizontal: layout.screenPadding,
            maxWidth: layout.maxWidth,
          },
        ]}
      >
        <Text variant="caption" tone="muted">
          {`${index + 1} de ${CARDS.length}`}
        </Text>
        {isLast ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pular a apresentação"
            hitSlop={12}
            disabled={finishing}
            onPress={finish}
          >
            <Text variant="small" tone="muted">
              Pular
            </Text>
          </Pressable>
        )}
      </View>

      {/* Em 1080x1920 o corpo mostra poucas linhas: a barra de rolagem fica
          visível (no Android ela some sozinha) para indicar que tem mais. */}
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        persistentScrollbar
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: layout.screenPadding,
            maxWidth: layout.maxWidth,
          },
        ]}
      >
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Ilustração: ${card.eyebrow}`}
          style={[
            styles.art,
            {
              borderRadius: radius['2xl'],
              backgroundColor: colors.accent,
              borderColor: colors.border,
            },
          ]}
        >
          <View
            style={[
              styles.halo,
              { backgroundColor: alpha(colors.highlight, 0.12) },
            ]}
          >
            <Icon size={72} color={colors.accentForeground} strokeWidth={1.5} />
          </View>
        </View>

        <View style={styles.texts}>
          <Text variant="micro" tone="highlight" style={styles.eyebrow}>
            {card.eyebrow.toUpperCase()}
          </Text>
          <Text variant="h1" accessibilityRole="header">
            {card.title}
          </Text>
          <Text variant="body" tone="muted">
            {card.body}
          </Text>
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            paddingHorizontal: layout.screenPadding,
            maxWidth: layout.maxWidth,
          },
        ]}
      >
        {/* Fora do ScrollView: com texto longo o botão ficava abaixo da dobra
            (altura visível zero nos cards 1 e 5). Aqui ele sempre aparece. */}
        {voice ? (
          <Button
            title={isSpeaking ? 'Parar' : 'Ouvir'}
            variant="outline"
            accessibilityLabel={
              isSpeaking ? 'Parar a leitura' : `Ouvir: ${card.title}`
            }
            icon={
              isSpeaking ? (
                <Square size={16} color={colors.foreground} />
              ) : (
                <Volume2 size={16} color={colors.foreground} />
              )
            }
            onPress={listen}
            style={styles.listen}
          />
        ) : null}
        <View style={styles.dots} accessibilityElementsHidden>
          {CARDS.map((item, position) => (
            <View
              key={item.key}
              style={[
                styles.dot,
                position === index && styles.dotActive,
                {
                  backgroundColor:
                    position === index ? colors.highlight : colors.border,
                },
              ]}
            />
          ))}
        </View>
        <View style={styles.actions}>
          {index > 0 ? (
            <Button
              title="Voltar"
              variant="outline"
              size="lg"
              accessibilityLabel="Card anterior"
              icon={<ChevronLeft size={18} color={colors.foreground} />}
              onPress={() => goTo(index - 1)}
              style={styles.back}
            />
          ) : null}
          <Button
            title={isLast ? 'Começar' : 'Próximo'}
            size="lg"
            loading={finishing}
            onPress={isLast ? finish : () => goTo(index + 1)}
            style={styles.next}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 32,
  },
  content: {
    width: '100%',
    alignSelf: 'center',
    gap: 24,
    paddingTop: 16,
    paddingBottom: 24,
  },
  art: {
    aspectRatio: 4 / 3,
    width: '100%',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    width: 148,
    height: 148,
    borderRadius: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { gap: 8 },
  eyebrow: { letterSpacing: 2 },
  listen: { alignSelf: 'flex-start' },
  footer: { width: '100%', alignSelf: 'center', gap: 16 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotActive: { width: 20 },
  actions: { flexDirection: 'row', gap: 12 },
  back: { flex: 1 },
  next: { flex: 2 },
});
