import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Receipt from 'lucide-react-native/icons/receipt';
import type { ScreenProps } from '../../../../app/navigation';
import type { LocalFile } from '../../../../core/device/types';
import { Screen } from '../../../../shared/layout';
import {
  Button,
  Card,
  Chip,
  InlineError,
  Input,
  Text,
} from '../../../../shared/ui';
import { useQuery } from '../../../../shared/hooks/useQuery';
import { todayInBrasilia } from '../../../../shared/date';
import { useTheme } from '../../../../shared/theme';
import { useSession } from '../../../auth';
import {
  ReadPhotoButton,
  receiptDateWarning,
  receiptPatch,
  suggestedLabel,
  useSuggestedFields,
  type PhotoSuggestion,
  type ReceiptFields,
} from '../../../ligeirin';
import {
  createRefuel,
  fetchOpenTrip,
  uploadTripFile,
} from '../../data/tripRepository';
import {
  type Fuel,
  parseBrazilianNumber,
  parseOdometer,
  validateRefuel,
} from '../../domain';
import { PhotoField } from '../components/PhotoField';
import { tripQueryKeys } from '../queryKeys';

type UploadedFile = { uri: string; path: string };

export function RefuelScreen({ navigation, route }: ScreenProps<'Refuel'>) {
  const { tripId } = route.params;
  const { user } = useSession();
  const { colors } = useTheme();
  const openTripQuery = useQuery(
    user ? tripQueryKeys.openTrip(user.id) : null,
    fetchOpenTrip,
  );
  const [receipt, setReceipt] = useState<LocalFile | null>(null);
  const [odometerPhoto, setOdometerPhoto] = useState<LocalFile | null>(null);
  const [gauge, setGauge] = useState<LocalFile | null>(null);
  const [chosenFuel, setChosenFuel] = useState<Fuel | null>(null);
  const fuel = chosenFuel ?? openTripQuery.data?.fuel ?? null;
  const [liters, setLiters] = useState('');
  const [price, setPrice] = useState('');
  const [odometer, setOdometer] = useState('');
  const [station, setStation] = useState('');
  const [askedForReceipt, setAskedForReceipt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const suggested = useSuggestedFields();
  const [uploadedReceipt, setUploadedReceipt] = useState<UploadedFile | null>(
    null,
  );
  const [receiptWarning, setReceiptWarning] = useState<string | null>(null);

  async function uploadReceiptForReading(): Promise<string> {
    if (!user || !receipt) {
      throw new Error('missing_receipt');
    }
    if (uploadedReceipt?.uri === receipt.uri) {
      return uploadedReceipt.path;
    }
    const path = await uploadTripFile(user.id, tripId, 'cupom', receipt);
    setUploadedReceipt({ uri: receipt.uri, path });
    return path;
  }

  function applyReceiptSuggestion(suggestion: PhotoSuggestion): number {
    if (suggestion.kind !== 'receipt') {
      return 0;
    }
    const patch = receiptPatch({ price, liters, station }, suggestion);
    if (patch.price !== undefined) {
      setPrice(patch.price);
    }
    if (patch.liters !== undefined) {
      setLiters(patch.liters);
    }
    if (patch.station !== undefined) {
      setStation(patch.station);
    }
    setReceiptWarning(receiptDateWarning(suggestion, todayInBrasilia()));
    const keys = Object.keys(patch);
    suggested.mark(keys);
    return keys.length;
  }

  function edit(field: keyof ReceiptFields, set: (text: string) => void) {
    return (text: string) => {
      set(text);
      suggested.clear(field);
    };
  }

  // Sem limpar, "Faltam as fotos..." ficava na tela depois de anexar até o
  // próximo Salvar (que valida tudo de novo).
  function changePhoto(set: (file: LocalFile) => void) {
    return (file: LocalFile) => {
      set(file);
      setError(null);
    };
  }

  const suggestedBorder = (field: keyof ReceiptFields) =>
    suggested.has(field) ? { borderColor: colors.warning } : undefined;

  async function save(withoutReceipt: boolean) {
    const invalid = validateRefuel({
      liters,
      price,
      odometer,
      fuel,
      hasOdometerPhoto: !!odometerPhoto,
      hasGaugePhoto: !!gauge,
    });
    setError(invalid);
    if (invalid || !user || !fuel || !odometerPhoto || !gauge) {
      return;
    }

    if (!receipt && !withoutReceipt) {
      setAskedForReceipt(true);
      return;
    }
    setSubmitting(true);
    try {
      const [receiptPath, odometerPath, gaugePath] = await Promise.all([
        receipt
          ? uploadedReceipt?.uri === receipt.uri
            ? Promise.resolve(uploadedReceipt.path)
            : uploadTripFile(user.id, tripId, 'cupom', receipt)
          : Promise.resolve(null),
        uploadTripFile(user.id, tripId, 'odometro', odometerPhoto),
        uploadTripFile(user.id, tripId, 'marcador', gauge),
      ]);
      await createRefuel({
        tripId,
        fuel,
        liters: parseBrazilianNumber(liters)!,
        totalPrice: parseBrazilianNumber(price)!,
        odometer: parseOdometer(odometer)!,
        station,
        receiptPhoto: receiptPath,
        odometerPhoto: odometerPath,
        gaugePhoto: gaugePath,
      });
      navigation.goBack();
    } catch {
      setError(
        'Não deu pra salvar o abastecimento. Confere a internet e tenta de novo.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <PhotoField
        title="Cupom fiscal"
        hint="O cupom do posto, com o valor e os litros."
        photo={receipt}
        onPhoto={file => {
          setReceipt(file);
          setAskedForReceipt(false);
          setReceiptWarning(null);
        }}
      />
      {receipt && user ? (
        <ReadPhotoButton
          key={receipt.uri}
          kind="receipt"
          upload={uploadReceiptForReading}
          onSuggestion={applyReceiptSuggestion}
          disabled={submitting}
        />
      ) : null}
      {receiptWarning ? (
        <Text variant="small" tone="warning">
          {receiptWarning}
        </Text>
      ) : null}
      <PhotoField
        title="Odômetro"
        hint="O painel mostrando o km agora."
        photo={odometerPhoto}
        onPhoto={changePhoto(setOdometerPhoto)}
      />
      <PhotoField
        title="Marcador depois de abastecer"
        hint="O ponteiro ou as barrinhas do tanque."
        photo={gauge}
        onPhoto={changePhoto(setGauge)}
      />

      <View style={styles.section}>
        <Text variant="small">Combustível</Text>
        <View style={styles.chips}>
          <Chip
            label="Gasolina"
            selected={fuel === 'gasoline'}
            onPress={() => setChosenFuel('gasoline')}
          />
          <Chip
            label="Etanol"
            selected={fuel === 'ethanol'}
            onPress={() => setChosenFuel('ethanol')}
          />
        </View>
        <Input
          label={suggestedLabel('Valor pago (R$)', suggested.has('price'))}
          keyboardType="decimal-pad"
          value={price}
          onChangeText={edit('price', setPrice)}
          placeholder="Ex.: 30,00"
          style={suggestedBorder('price')}
        />
        <Input
          label={suggestedLabel('Litros', suggested.has('liters'))}
          keyboardType="decimal-pad"
          value={liters}
          onChangeText={edit('liters', setLiters)}
          placeholder="Ex.: 5,12"
          style={suggestedBorder('liters')}
        />
        <Input
          label="Km no odômetro"
          keyboardType="number-pad"
          value={odometer}
          onChangeText={setOdometer}
          maxLength={7}
        />
        <Input
          label={suggestedLabel('Posto (opcional)', suggested.has('station'))}
          value={station}
          onChangeText={edit('station', setStation)}
          maxLength={120}
          style={suggestedBorder('station')}
        />
      </View>

      {/* Junto do salvar: no topo do formulário o aviso ficava fora da tela. */}
      {askedForReceipt && !receipt ? (
        <Card style={[styles.nudge, { borderColor: colors.warning }]}>
          <View style={styles.row}>
            <Receipt size={18} color={colors.warning} />
            <Text variant="title">Sem o cupom, rapaz?</Text>
          </View>
          <Text variant="small">
            É o cupom que transforma o abastecimento em dado de verdade. Com ele
            dá pra saber o preço real do posto e pegar consumo fora do normal na
            sua moto. Pede pro frentista, leva 10 segundos.
          </Text>
          {/* Do tamanho do texto, à esquerda: esticado, a borda direita ficava
              sob o SOS flutuante. */}
          <Button
            title="Registrar sem cupom"
            variant="ghost"
            size="sm"
            style={styles.skip}
            onPress={() => save(true)}
            disabled={submitting}
          />
        </Card>
      ) : null}
      {error ? <InlineError text={error} /> : null}
      <Button
        title="Salvar abastecimento"
        size="lg"
        fullWidth
        loading={submitting}
        disabled={submitting}
        onPress={() => save(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  nudge: { gap: 8, borderWidth: 1 },
  skip: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
