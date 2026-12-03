const mockList = jest.fn();
const mockRemove = jest.fn();

jest.mock('../src/core/supabase/client', () => ({
  supabase: {
    storage: { from: () => ({ list: mockList, remove: mockRemove }) },
  },
}));

import { deleteMyPhotos } from '../src/features/profile/data/profileRepository';

const names = (...items: string[]) => ({
  data: items.map(name => ({ name })),
  error: null,
});

beforeEach(() => {
  mockList.mockReset();
  mockRemove.mockReset().mockImplementation(async (paths: string[]) => ({
    data: paths.map(name => ({ name })),
    error: null,
  }));
});

test('apaga as fotos de cada jornada da pasta do usuário', async () => {
  mockList.mockImplementation(async (prefix: string) => {
    if (prefix === 'u1') {
      return names('j1', 'j2');
    }
    if (prefix === 'u1/j1') {
      return names('painel-1.jpg', 'cupom-2.jpg');
    }
    return names();
  });

  await deleteMyPhotos('u1');

  expect(mockRemove).toHaveBeenCalledTimes(1);
  expect(mockRemove).toHaveBeenCalledWith([
    'u1/j1/painel-1.jpg',
    'u1/j1/cupom-2.jpg',
  ]);
});

test('erro ao listar interrompe a exclusão', async () => {
  mockList.mockResolvedValue({ data: null, error: new Error('fora') });

  await expect(deleteMyPhotos('u1')).rejects.toThrow('fora');
  expect(mockRemove).not.toHaveBeenCalled();
});

test('remove negado pela RLS (lista vazia) falha em vez de seguir', async () => {
  mockList.mockImplementation(async (prefix: string) =>
    prefix === 'u1' ? names('j1') : names('painel-1.jpg'),
  );
  mockRemove.mockResolvedValue({ data: [], error: null });

  await expect(deleteMyPhotos('u1')).rejects.toThrow('fotos_nao_apagadas');
});
