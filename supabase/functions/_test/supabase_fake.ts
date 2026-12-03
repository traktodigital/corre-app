import { json, type Route } from './support.ts';

export const SUPABASE_URL = 'https://proj.supabase.co';
export const UID = '11111111-2222-4333-8444-555555555555';
export const JWT = 'jwt.do.usuario';

export const SECRET_MARKERS = [
  'SEGREDO',
  'Maria',
  'Souza',
  '123.456.789',
  '62999998888',
  'ABC1D23',
  'celula',
  'foto',
  'cpf',
  'placa',
  'telefone',
  'cnpj',
  'odometro',
  'latitude',
  'email',
];

const PERIOD = {
  jornadas: 1,
  km: 148.6,
  horas: 9.5,
  litros: 4.6,
  gasto_combustivel: 28.93,
  ganho_total: 312.4,
  lucro: 283.47,
  custo_km: 0.19,
  ganho_km: 2.1,
  ganho_hora: 32.88,
  celula: 'SEGREDO-celula',
  por_app: [
    {
      app: 'ifood',
      valor: 198.4,
      corridas: 14,
      por_corrida: 14.17,
      cpf: 'SEGREDO',
    },
    { app: '99', valor: 114, corridas: 9, por_corrida: 12.67 },
  ],
};

const WEEK = {
  ...PERIOD,
  jornadas: 6,
  km: 811.6,
  ganho_total: 1742.3,
  lucro: 1569.18,
};

export type SupabaseOptions = {
  user?: 'ok' | 'invalid' | 'down';
  consent?: unknown;
  consume?: unknown;
  rpcStatus?: Record<string, number>;
  userName?: string | null;
  signed?: 'ok' | 'missing';
  file?: { bytes: Uint8Array; status?: number };
};

export function supabaseRoutes(options: SupabaseOptions = {}): Route {
  return call => {
    if (!call.url.href.startsWith(SUPABASE_URL)) {
      return undefined;
    }
    const path = call.url.pathname;
    if (path === '/auth/v1/user') {
      if (options.user === 'invalid') {
        return json(401, { code: 'bad_jwt' });
      }
      if (options.user === 'down') {
        return json(500, { code: 'unexpected_failure' });
      }
      if (call.headers.get('Authorization') !== `Bearer ${JWT}`) {
        return json(401, { code: 'bad_jwt' });
      }
      return json(200, {
        id: UID,
        email: 'SEGREDO@x.com',
        phone: '62999998888',
      });
    }
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(path)?.[1];
    if (rpc) {
      const status = options.rpcStatus?.[rpc];
      if (status) {
        return json(status, { code: 'XX000', message: 'falha' });
      }
      const args = JSON.parse(call.body ?? '{}');
      switch (rpc) {
        case 'ligeirin_tem_consentimento':
          return json(200, options.consent ?? true);
        case 'ligeirin_consumir':
          return json(200, options.consume ?? true);
        case 'resumo_jornadas':
          return json(
            200,
            args._inicio && args._inicio < '2026-11-29' ? WEEK : PERIOD,
          );
        case 'comparar_apps':
          return json(200, {
            inicio: args._inicio,
            fim: args._fim,
            jornadas_multi_app: 3,
            apps: [
              {
                app: 'ifood',
                jornadas: 9,
                km: 1198.4,
                horas: 80.5,
                ganho: 2698.2,
                corridas: 120,
                ganho_km: 2.25,
                ganho_hora: 33.52,
                por_corrida: 22.49,
                placa: 'ABC1D23',
              },
            ],
          });
        case 'listar_abastecimentos':
          return json(200, [
            {
              data: '2026-11-30',
              combustivel: 'gasolina',
              litros: 4.6,
              valor_total: 28.93,
              preco_litro: 6.29,
              posto: 'Posto Avenida T-63',
              sem_cupom: false,
              posto_cnpj: 'SEGREDO',
              foto_cupom: 'SEGREDO/foto.jpg',
              celula: 'SEGREDO',
              odometro: 45210,
            },
          ]);
      }
      return json(404, { code: 'PGRST202' });
    }
    if (path === '/rest/v1/apps_entrega') {
      return json(200, [
        { id: 'ifood', nome: 'iFood' },
        { id: '99', nome: '99' },
        { id: 'outro', nome: 'Outro' },
      ]);
    }
    if (path === '/rest/v1/jornadas') {
      return json(200, [
        {
          id: '99999999-8888-4777-8666-555555555555',
          status: 'encerrada',
          iniciada_em: '2026-11-30T10:40:00+00:00',
          encerrada_em: '2026-11-30T20:10:00+00:00',
          celula: 'SEGREDO',
          latitude: -16.6,
          jornada_ganhos: [{ app_id: 'ifood' }, { app_id: '99' }],
        },
      ]);
    }
    if (path === '/rest/v1/usuarios') {
      return json(
        200,
        options.userName === null
          ? []
          : [
              {
                nome: options.userName ?? 'MARIA DA SOUZA',
              },
            ],
      );
    }
    if (
      path.startsWith('/storage/v1/object/sign/jornada-fotos/') &&
      call.method === 'POST'
    ) {
      if (options.signed === 'missing') {
        return json(400, { statusCode: '404', error: 'not_found' });
      }
      const object = path.slice('/storage/v1/object/sign/'.length);
      return json(200, { signedURL: `/object/sign/${object}?token=abc` });
    }
    if (
      path.startsWith('/storage/v1/object/sign/jornada-fotos/') &&
      call.method === 'GET'
    ) {
      const file = options.file ?? {
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]),
      };
      return new Response(new Blob([file.bytes as Uint8Array<ArrayBuffer>]), {
        status: file.status ?? 200,
      });
    }
    return undefined;
  };
}
