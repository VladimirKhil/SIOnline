/** @jest-environment jsdom */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import SIContentClient from 'sicontent-client';
import RoomOptions from '../src/components/panels/RoomOptions/RoomOptions';
import DataContext from '../src/model/DataContext';
import PackageType from '../src/model/enums/PackageType';
import localization from '../src/model/resources/localization';
import reducer from '../src/state/reducer';
import { computerAccountsChanged } from '../src/state/commonSlice';
import { setName, setPackageFolder, setPackageType } from '../src/state/gameSlice';
import onlineActionCreators from '../src/state/online/onlineActionCreators';

function makeStore(dataContext: DataContext) {
	return configureStore({
		reducer,
		middleware: getDefaultMiddleware => getDefaultMiddleware({
			serializableCheck: false,
			thunk: { extraArgument: dataContext },
		}),
	});
}

function folderFile(name: string, path: string, content = ''): File {
	const file = new File([content], name);
	Object.defineProperty(file, 'webkitRelativePath', { value: path });
	return file;
}

describe('folder packages', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('selects SIQ files from a folder and reports a folder without packages', () => {
		const store = makeStore({} as DataContext);
		const container = document.createElement('div');
		document.body.appendChild(container);

		act(() => {
			ReactDOM.render(<Provider store={store}><RoomOptions
				isSingleGame
				isSIStorageOpen={false}
				userName="Player"
				setUserName={() => {}}
				useAuth={false}
				setUseAuth={() => {}}
				onNameBlur={() => {}}
				onCreate={() => {}}
				setIsSIStorageOpen={() => {}}
			/></Provider>, container);
		});

		const input = container.querySelector<HTMLInputElement>('input[aria-label="Game package folder"]')!;
		expect(input.hasAttribute('webkitdirectory')).toBe(true);

		const first = folderFile('first.SIQ', 'Quiz/first.SIQ');
		const second = folderFile('second.siq', 'Quiz/sub/second.siq');
		const other = folderFile('notes.txt', 'Quiz/notes.txt');
		Object.defineProperty(input, 'files', { configurable: true, value: [other, first, second] });
		act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });

		expect(store.getState().game.package).toMatchObject({
			type: PackageType.Folder,
			name: 'Quiz',
			files: [first, second],
		});
		expect(container.textContent).toContain(localization.packageFileWarning);

		Object.defineProperty(input, 'files', { configurable: true, value: [other] });
		act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });
		expect(store.getState().common.userError).toBe(localization.packageFolderEmpty);
		expect(store.getState().game.package.files).toEqual([first, second]);

		act(() => { store.dispatch(setPackageType(PackageType.Random)); });
		expect(store.getState().game.package.files).toEqual([]);
		ReactDOM.unmountComponentAtNode(container);
		container.remove();
	});

	it('chooses a package at each creation and uses the normal upload and game request', async () => {
		const contentClient = new SIContentClient({ serviceUri: 'https://content.example' });
		const upload = jest.spyOn(contentClient, 'uploadPackageIfNotExistAsync').mockResolvedValue('package-uri');
		const runGame = jest.fn().mockRejectedValue(new Error('Stopped after request'));
		const dataContext: DataContext = {
			...({} as DataContext),
			contentClients: [contentClient],
			gameClient: { ...({} as DataContext['gameClient']), runGame2Async: runGame },
			host: {} as DataContext['host'],
		};
		const store = makeStore(dataContext);
		const first = folderFile('first.siq', 'Quiz/first.siq');
		const second = folderFile('second.siq', 'Quiz/second.siq');
		store.dispatch(computerAccountsChanged([]));
		store.dispatch(setName('Game'));
		store.dispatch(setPackageFolder({ name: 'Quiz', files: [first, second] }));
		const random = jest.spyOn(Math, 'random');

		random.mockReturnValue(0);
		await store.dispatch(onlineActionCreators.createNewGame(false, store.dispatch, 'Player'));
		random.mockReturnValue(0.99);
		await store.dispatch(onlineActionCreators.createNewGame(false, store.dispatch, 'Player'));

		expect(upload.mock.calls.map(call => call[1])).toEqual([first, second]);
		expect(runGame).toHaveBeenCalledTimes(2);
		expect(runGame.mock.calls[0][0].packageInfo).toMatchObject({
			uri: 'package-uri',
			contentServiceUri: 'https://content.example',
		});
	});

	it('rejects an oversized selected package before uploading', async () => {
		const contentClient = new SIContentClient({ serviceUri: 'https://content.example' });
		const upload = jest.spyOn(contentClient, 'uploadPackageIfNotExistAsync');
		const store = makeStore({ contentClients: [contentClient], host: {} } as DataContext);
		const file = folderFile('large.siq', 'Quiz/large.siq');
		Object.defineProperty(file, 'size', { value: 101 * 1024 * 1024 });
		store.dispatch(computerAccountsChanged([]));
		store.dispatch(setName('Game'));
		store.dispatch(setPackageFolder({ name: 'Quiz', files: [file] }));

		await store.dispatch(onlineActionCreators.createNewGame(false, store.dispatch, 'Player'));

		expect(upload).not.toHaveBeenCalled();
		expect(store.getState().common.userError).toContain(localization.packageIsTooBig);
	});
});
