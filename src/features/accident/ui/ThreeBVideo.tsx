import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Video, { type VideoRef } from 'react-native-video';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import Volume2 from 'lucide-react-native/icons/volume-2';
import VolumeX from 'lucide-react-native/icons/volume-x';
import { Text } from '../../../shared/ui';

// Vídeo da 3B embutido no app (540x960, 24 s, 1,9 MB): não gasta dados móveis.
const source = require('../../../assets/partners/3b-video.mp4');

// Começa sozinho, mudo e em loop (a legenda está gravada na imagem). Tocar liga
// o som e o vídeo vai até o fim; no fim, tocar recomeça. Pausa fora da tela.
export function ThreeBVideo() {
  const focused = useIsFocused();
  const player = useRef<VideoRef>(null);
  const [muted, setMuted] = useState(true);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);

  if (failed) {
    return null;
  }

  function press() {
    if (ended) {
      player.current?.seek(0);
      setEnded(false);
      return;
    }
    setMuted(value => !value);
  }

  const hint = ended
    ? 'Ver de novo'
    : muted
    ? 'Toque para ouvir'
    : 'Toque para tirar o som';
  const Icon = ended ? RotateCcw : muted ? VolumeX : Volume2;

  return (
    <View style={styles.frame}>
      <Video
        ref={player}
        source={source}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        paused={!focused || ended}
        muted={muted}
        repeat={muted}
        disableFocus={muted}
        mixWithOthers={muted ? 'mix' : 'inherit'}
        onEnd={() => setEnded(true)}
        onError={() => setFailed(true)}
      />
      {/* Por cima do vídeo: no Android a view do player segura o toque. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Vídeo da 3B Indenizações. ${hint}`}
        onPress={press}
        style={styles.overlay}
      >
        <View style={styles.hint}>
          <Icon size={16} color="#ffffff" />
          <Text variant="small" style={styles.hintText}>
            {hint}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '64%',
    aspectRatio: 9 / 16,
    alignSelf: 'center',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 10,
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  hintText: { color: '#ffffff' },
});
