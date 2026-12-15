import GameServerClient from '../src/client/GameServerClient';
import GameClient from '../src/client/game/GameClient';
import SIHostClient from '../src/client/SIHostClient';
import DataContext from '../src/model/DataContext';
import { initialState } from '../src/state/State';
import { AppDispatch } from '../src/state/store';

const serverUri = 'https://server.example.com';
const proxyUri = 'https://proxy.example.com';
const hostInfo = {
	name: 'Server',
	license: 'License',
	maxPackageSizeMb: 100,
	siHosts: {},
	contentPublicBaseUrls: [],
	contentInfos: [{ serviceUri: 'https://content.example.com/' }],
	storageInfos: [],
};

describe('server initialization URI selection', () => {
	const originalFetch = global.fetch;
	let fetchMock: jest.Mock;
	let dataContext: DataContext;
	let dispatch: jest.Mock;
	let load: typeof import('../src/logic/ServerInitializer').ensureServerInfoLoadedAsync;

	beforeEach(() => {
		jest.resetModules();
		load = require('../src/logic/ServerInitializer').ensureServerInfoLoadedAsync;
		fetchMock = jest.fn(async (url: string) => {
			const body = url.includes('/api/si/servers/')
				? [{ uri: serverUri, proxyUri }]
				: url.endsWith('/host') ? hostInfo : ['Bot'];
			return { ok: true, json: async () => body };
		});
		global.fetch = fetchMock;
		dispatch = jest.fn();
		dataContext = {
			config: { serverDiscoveryUri: 'https://discovery.example.com', siStatisticsServiceUri: '', appRegistryServiceUri: '' },
			serverUri: '',
			gameClient: new GameServerClient(''),
			game: new GameClient(new SIHostClient()),
			contentUris: null,
			contentClients: [],
			storageClients: [],
			host: { getStorage: () => ({}) } as DataContext['host'],
		};
	});

	afterEach(() => {
		global.fetch = originalFetch;
		jest.restoreAllMocks();
	});

	function initialize(useProxy = true) {
		const state = {
			...initialState,
			settings: { ...initialState.settings, useProxy2: useProxy, appSettings: { ...initialState.settings.appSettings, culture: 'en' } },
		};
		return load(dispatch as AppDispatch, () => state, dataContext);
	}

	it('loads through the proxy and keeps using it for subsequent requests', async () => {
		await initialize();
		await dataContext.gameClient.getComputerAccountsAsync('en-US');

		expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
			expect.stringContaining('/api/si/servers/'),
			`${proxyUri}/api/v1/info/host`,
			`${proxyUri}/api/v1/info/bots`,
			`${proxyUri}/api/v1/info/bots`,
		]);
		expect(dataContext.serverUri).toBe(serverUri);
	});

	it('falls back to the server if a proxy request fails and keeps using it', async () => {
		const normalFetch = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation((url: string) => url === `${proxyUri}/api/v1/info/bots`
			? Promise.resolve({ ok: false, status: 502, text: async () => 'Bad gateway' })
			: normalFetch(url));
		jest.spyOn(console, 'warn').mockImplementation(() => {});

		await initialize();
		await dataContext.gameClient.getComputerAccountsAsync('en-US');

		expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
			expect.stringContaining('/api/si/servers/'),
			`${proxyUri}/api/v1/info/host`,
			`${proxyUri}/api/v1/info/bots`,
			`${serverUri}/api/v1/info/host`,
			`${serverUri}/api/v1/info/bots`,
			`${serverUri}/api/v1/info/bots`,
		]);
	});

	it('uses the server directly when the proxy is disabled', async () => {
		await initialize(false);

		expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
			expect.stringContaining('/api/si/servers/'),
			`${serverUri}/api/v1/info/host`,
			`${serverUri}/api/v1/info/bots`,
		]);
	});

	it('uses the server directly when no proxy is available', async () => {
		const normalFetch = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation((url: string) => url.includes('/api/si/servers/')
			? Promise.resolve({ ok: true, json: async () => [{ uri: serverUri }] })
			: normalFetch(url));

		await initialize();

		expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
			expect.stringContaining('/api/si/servers/'),
			`${serverUri}/api/v1/info/host`,
			`${serverUri}/api/v1/info/bots`,
		]);
	});

	it('propagates the error if both proxy and server requests fail', async () => {
		const normalFetch = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation((url: string) => url.includes('/api/v1/info/')
			? Promise.reject(new Error(url.startsWith(proxyUri) ? 'Proxy failed' : 'Server failed'))
			: normalFetch(url));
		jest.spyOn(console, 'warn').mockImplementation(() => {});

		await expect(initialize()).rejects.toThrow('Server failed');
		expect(fetchMock).toHaveBeenCalledWith(`${serverUri}/api/v1/info/host`, expect.anything());
	});
});
