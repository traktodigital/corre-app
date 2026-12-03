import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Paperclip from 'lucide-react-native/icons/paperclip';
import type { ScreenProps } from '../../../../app/navigation';
import { pickFiles } from '../../../../core/device/files';
import * as locationTracker from '../../../../core/device/location';
import type { LocalFile } from '../../../../core/device/types';
import { Screen } from '../../../../shared/layout';
import {
  Button,
  Card,
  ErrorState,
  InlineError,
  Input,
  ListSkeleton,
  Text,
  useDialog,
} from '../../../../shared/ui';
import { STALE, useQuery } from '../../../../shared/hooks/useQuery';
import { useTheme } from '../../../../shared/theme';
import { useSession } from '../../../auth';
import {
  dashboardPatch,
  earningsPatch,
  ReadPhotoButton,
  suggestedLabel,
  useSuggestedFields,
  type PhotoSuggestion,
} from '../../../ligeirin';
import {
  closeTrip,
  fetchOpenTrip,
  listDeliveryApps,
  saveEarning,
  uploadTripFile,
} from '../../data/tripRepository';
import {
  parseBrazilianNumber,
  parseOdometer,
  parseRideCount,
  validateEnd,
} from '../../domain';
import { PhotoField } from '../components/PhotoField';
import { ReceiptCounter } from '../components/ReceiptCounter';
import { tripQueryKeys } from '../queryKeys';

type EarningForm = { amount: string; rides: string; receipts: LocalFile[] };

const EMPTY_EARNING: EarningForm = { amount: '', rides: '', receipts: [] };

const amountField = (appId: string) => `amount:${appId}`;

function lastImage(files: LocalFile[]): LocalFile | null {
  const images = files.filter(file => file.type.startsWith('image/'));
  return images.length ? images[images.length - 1] : null;
}

export function EndTripScreen({ navigation, route }: ScreenProps<'EndTrip'>) {
  const dialog = useDialog();
  const { tripId } = route.params;
  const { user } = useSession();
  const { colors } = useTheme();
  const openTripQuery = useQuery(
    user ? tripQueryKeys.openTrip(user.id) : null,
    fetchOpenTrip,
  );
  const apps = useQuery(tripQueryKeys.deliveryApps, listDeliveryApps, {
    staleMs: STALE.reference,
  });
  const [photo, setPhoto] = useState<LocalFile | null>(null);
  const [odometer, setOdometer] = useState('');
  const [earnings, setEarnings] = useState<Record<string, EarningForm>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const suggested = useSuggestedFields();
  const [uploaded, setUploaded] = useState<Record<string, string>>({});

  const trip = openTripQuery.data;
  const appName = (id: string) => apps.data?.find(a => a.id === id)?.name ?? id;
  const earningFor = (appId: string): EarningForm =>
    earnings[appId] ?? EMPTY_EARNING;
  const updateEarning = (appId: string, patch: Partial<EarningForm>) =>
    setEarnings(current => ({
      ...current,
      [appId]: { ...earningFor(appId), ...patch },
    }));

  async function uploadOnce(name: string, file: LocalFile): Promise<string> {
    if (!user) {
      throw new Error('missing_user');
    }
    const existing = uploaded[file.uri];
    if (existing) {
      return existing;
    }
    const path = await uploadTripFile(user.id, tripId, name, file);
    setUploaded(current => ({ ...current, [file.uri]: path }));
    return path;
  }

  function applyPanelSuggestion(suggestion: PhotoSuggestion): number {
    if (suggestion.kind !== 'dashboard') {
      return 0;
    }
    const patch = dashboardPatch({ odometer }, suggestion);
    if (patch.odometer === undefined) {
      return 0;
    }
    setOdometer(patch.odometer);
    suggested.mark(['odometer']);
    return 1;
  }

  function applyEarningsSuggestion(suggestion: PhotoSuggestion): number {
    if (suggestion.kind !== 'earnings' || !trip) {
      return 0;
    }
    const current = Object.fromEntries(
      trip.appIds.map(appId => [appId, earningFor(appId).amount]),
    );
    const patch = earningsPatch(current, suggestion, trip.appIds);
    const appIds = Object.keys(patch);
    for (const appId of appIds) {
      updateEarning(appId, { amount: patch[appId] });
    }
    suggested.mark(appIds.map(amountField));
    return appIds.length;
  }

  function changeOdometer(text: string) {
    setOdometer(text);
    suggested.clear('odometer');
  }

  // Sem limpar, "Falta a foto do painel." ficava na tela depois de anexar até
  // o próximo Encerrar (que valida tudo de novo).
  function changePhoto(file: LocalFile) {
    setPhoto(file);
    setError(null);
  }

  function changeAmount(appId: string, amount: string) {
    updateEarning(appId, { amount });
    suggested.clear(amountField(appId));
  }

  async function attach(appId: string) {
    const result = await pickFiles({ kinds: ['image', 'pdf'], multiple: true });
    if (result.status === 'error') {
      setError('Não deu pra abrir os arquivos.');
      return;
    }
    if (result.status === 'picked' && result.files.length) {
      updateEarning(appId, {
        receipts: [...earningFor(appId).receipts, ...result.files],
      });
    }
  }

  async function submit() {
    if (!user || !trip || !photo) {
      return;
    }
    setSubmitting(true);
    try {
      const tracker = await locationTracker.getState();
      const routePath = tracker?.file
        ? await uploadTripFile(user.id, tripId, 'trajeto', {
            uri: `file://${tracker.file}`,
            type: 'text/csv',
          }).catch(() => null)
        : null;
      const panelPath = await uploadOnce('painel-fim', photo);
      for (const appId of trip.appIds) {
        const form = earningFor(appId);
        const receiptPaths = await Promise.all(
          form.receipts.map(file => uploadOnce(`comprovante-${appId}`, file)),
        );
        await saveEarning(tripId, {
          appId,
          amount: parseBrazilianNumber(form.amount)!,
          rides: form.rides ? parseRideCount(form.rides) : null,
          receipts: receiptPaths,
        });
      }
      await closeTrip(tripId, {
        gpsKm: tracker?.tripId === tripId ? tracker.km : null,
        endOdometer: parseOdometer(odometer)!,
        endPanelPhoto: panelPath,
        routePath,
      });
      await locationTracker.stop();
      navigation.replace('TripSummary', {
        tripId,
        routeFile:
          tracker?.tripId === tripId ? tracker.file ?? undefined : undefined,
      });
    } catch {
      setError(
        'Não deu pra encerrar. Confere a internet e tenta de novo — o GPS continua contando.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function confirm() {
    if (!trip) {
      return;
    }
    const invalid = validateEnd({
      hasPhoto: !!photo,
      startOdometer: trip.startOdometer,
      endOdometer: odometer,
      earnings: trip.appIds.map(appId => ({
        app: appName(appId),
        amount: earningFor(appId).amount,
      })),
    });
    setError(invalid);
    if (invalid) {
      return;
    }
    const withoutReceipt = trip.appIds.filter(
      appId => earningFor(appId).receipts.length === 0,
    );
    if (withoutReceipt.length === 0) {
      return submit();
    }
    dialog(
      'Falta comprovante',
      `${withoutReceipt
        .map(appName)
        .join(
          ', ',
        )} sem print ou PDF. Sem o comprovante, o ganho conta menos na comparação entre apps.`,
      [
        { text: 'Anexar', style: 'cancel' },
        { text: 'Encerrar assim', onPress: submit },
      ],
    );
  }

  if (trip === undefined && openTripQuery.loading) {
    return (
      <Screen>
        <ListSkeleton />
      </Screen>
    );
  }
  if (!trip || trip.id !== tripId) {
    return (
      <Screen>
        <ErrorState
          title="Essa jornada já foi encerrada"
          description="Volta pra aba Entregas pra ver o resumo."
          onRetry={() => navigation.goBack()}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.section}>
        <Text variant="h2">1. Painel no fim do dia</Text>
        <PhotoField
          title="Foto do painel"
          hint="Com o odômetro aparecendo."
          photo={photo}
          onPhoto={changePhoto}
        />
        {photo ? (
          <ReadPhotoButton
            key={photo.uri}
            kind="dashboard"
            upload={() => uploadOnce('painel-fim', photo)}
            onSuggestion={applyPanelSuggestion}
            disabled={submitting}
          />
        ) : null}
        <Input
          label={suggestedLabel('Km no odômetro', suggested.has('odometer'))}
          keyboardType="number-pad"
          value={odometer}
          onChangeText={changeOdometer}
          maxLength={7}
          style={
            suggested.has('odometer')
              ? { borderColor: colors.warning }
              : undefined
          }
          placeholder={
            trip.startOdometer !== null
              ? `Abriu com ${trip.startOdometer}`
              : undefined
          }
        />
      </View>

      <View style={styles.section}>
        <Text variant="h2">2. Quanto cada app pagou hoje</Text>
        <Text variant="small" tone="muted">
          Manda o print ou o PDF do resumo de ganhos de cada app.
        </Text>
        {trip.appIds.map(appId => {
          const form = earningFor(appId);
          const image = lastImage(form.receipts);
          const amountSuggested = suggested.has(amountField(appId));
          return (
            <Card key={appId} style={styles.app}>
              <Text variant="title">{appName(appId)}</Text>
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Input
                    label={suggestedLabel('Ganho (R$)', amountSuggested)}
                    keyboardType="decimal-pad"
                    value={form.amount}
                    onChangeText={amount => changeAmount(appId, amount)}
                    placeholder="0,00"
                    style={
                      amountSuggested
                        ? { borderColor: colors.warning }
                        : undefined
                    }
                  />
                </View>
                <View style={styles.flex}>
                  <Input
                    label="Corridas"
                    keyboardType="number-pad"
                    value={form.rides}
                    onChangeText={rides => updateEarning(appId, { rides })}
                    maxLength={3}
                  />
                </View>
              </View>
              <View style={styles.rowBetween}>
                <ReceiptCounter total={form.receipts.length} />
                <Button
                  title="Anexar"
                  size="sm"
                  variant="outline"
                  icon={<Paperclip size={14} color={colors.foreground} />}
                  onPress={() => attach(appId)}
                />
              </View>
              {image ? (
                <ReadPhotoButton
                  key={image.uri}
                  kind="earnings"
                  upload={() => uploadOnce(`comprovante-${appId}`, image)}
                  onSuggestion={applyEarningsSuggestion}
                  disabled={submitting}
                />
              ) : null}
            </Card>
          );
        })}
      </View>

      {error ? <InlineError text={error} /> : null}
      <Button
        title="Encerrar e ver o resumo"
        size="lg"
        fullWidth
        loading={submitting}
        disabled={submitting}
        onPress={confirm}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  app: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  flex: { flex: 1 },
});
