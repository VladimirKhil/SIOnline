import { Action, ActionCreator, Dispatch } from 'redux';
import State from '../State';
import DataContext from '../../model/DataContext';
import getErrorMessage from '../../utils/ErrorHelpers';
import localization from '../../model/resources/localization';
import SIContentClient, { SIContentServiceError } from 'sicontent-client';
import JoinGame2Result from '../../client/contracts/JoinGame2Result';
import PackageInfo from '../../client/contracts/PackageInfo';
import { ThunkAction } from 'redux-thunk';
import AccountSettings from '../../client/contracts/AccountSettings';
import Role from '../../client/models/Role';
import Constants from '../../model/enums/Constants';
import ServerAppSettings from '../../client/contracts/ServerAppSettings';
import GameType from '../../model/GameType';
import { getFullCulture } from '../../utils/StateHelpers';
import GameSettings from '../../client/contracts/GameSettings';
import PackageType from '../../model/enums/PackageType';
import PackageType2 from '../../client/contracts/PackageType';
import Sex from '../../client/models/enums/Sex';
import roomActionCreators from '../room/roomActionCreators';
import * as GameErrorsHelper from '../../utils/GameErrorsHelper';
import actionCreators from '../../logic/actionCreators';
import ServerTimeSettings from '../../client/contracts/ServerTimeSettings';
import Path from '../../model/enums/Path';
import ServerSex from '../../client/contracts/ServerSex';
import ServerRole from '../../client/contracts/ServerRole';
import { userErrorChanged } from '../commonSlice';
import WellKnownSIContentServiceErrorCode from 'sicontent-client/dist/models/WellKnownSIContentServiceErrorCode';
import RandomPackageParameters from 'sistorage-client/dist/models/RandomPackageParameters';
import SIStorageServiceError from 'sistorage-client/dist/models/SIStorageServiceError';
import { AppDispatch } from '../store';
import { showWelcome, tableReset } from '../tableSlice';
import RunGameRequest2 from '../../client/models/RunGameRequest2';
import AccountType from '../../client/models/enums/AccountType';
import GameMode2 from '../../client/models/enums/GameMode';
import Gender from '../../client/models/enums/Gender';

import {
	ContextView,
	DecisionType,
	nameChanged,
	resetQuestionCounter,
	setAreSumsEditable,
	setContext,
	setDecisionType,
	setIsGameStarted,
	resetValidationState,
	setRoomRole,
	setRoundsNames,
	stopTimer,
} from '../room2Slice';

import { GameState, PackageData, setGameSet } from '../gameSlice';
import { saveStateToStorage } from '../StateHelpers';
import { INavigationState } from '../uiSlice';
import { navigate } from '../../utils/Navigator';
import { UnknownAction } from '@reduxjs/toolkit';
import {
	downloadPackageFinished,
	downloadPackageStarted,
	gameCreationEnd,
	gameCreationStart,
	joinGameFinished,
	joinGameStarted,
	newGameCancel,
	passwordChanged,
	uploadPackageFinished,
	uploadPackageProgress,
	uploadPackageStarted
} from '../online2Slice';
import WellKnownSIStorageServiceErrorCode from 'sistorage-client/dist/models/WellKnownSIStorageServiceErrorCode';
import { initRoom } from '../serverActions';
import AuthorizationMode from '../../client/contracts/AuthorizationMode';

async function uploadPackageAsync2(
	contentClient: SIContentClient,
	packageData: File,
	packageSource: string | null,
	dispatch: AppDispatch,
): Promise<PackageInfo> {
	try {
		const packageUri = await contentClient.uploadPackageIfNotExistAsync(
			packageData.name,
			packageData,
			() => dispatch(uploadPackageStarted()),
			(progress: number) => {
				dispatch(uploadPackageProgress(progress));
			},
			() => dispatch(uploadPackageFinished())
		);

		return {
			type: PackageType2.Content,
			uri: packageUri,
			contentServiceUri: contentClient.options.serviceUri,
			secret: null,
			source: packageSource,
		};
	} catch (error) {
		switch ((error as SIContentServiceError)?.errorCode) {
			case WellKnownSIContentServiceErrorCode.BadPackageFile:
				throw new Error(localization.badPackage);

			case WellKnownSIContentServiceErrorCode.FileTooLarge:
				throw new Error(localization.packageIsTooBig);

			default:
				throw error;
		}
	}
}

function getRandomValue(): number {
	const array = new Uint32Array(1);
	crypto.getRandomValues(array);

	return array[0];
}

const initGameAsync = async (
	dispatch: Dispatch<any>,
	appDispatch: AppDispatch,
	gameId: number,
	name: string,
	role: Role,
	isAutomatic: boolean,
) => {
	appDispatch(setGameSet({ id: gameId, isAutomatic }));
	appDispatch(tableReset());
	appDispatch(showWelcome());
	appDispatch(setContext(ContextView.None));
	appDispatch(setDecisionType(DecisionType.None));
	appDispatch(resetValidationState());
	appDispatch(nameChanged(name));
	appDispatch(setRoomRole(role));
	appDispatch(stopTimer(0));
	appDispatch(stopTimer(1));
	appDispatch(stopTimer(2));
	appDispatch(setIsGameStarted(false));
	dispatch(roomActionCreators.afterQuestionStateChanged(false));
	dispatch(roomActionCreators.isQuestionChanged(false, ''));
	dispatch(roomActionCreators.gameMetadataChanged('', '', '', null));
	appDispatch(setAreSumsEditable(false));
	appDispatch(resetQuestionCounter());
	appDispatch(setRoundsNames([]));

	appDispatch(initRoom());
};

function getServerRole(role: Role) {
	if (role === Role.Viewer) {
		return ServerRole.Viewer;
	}

	return role === Role.Player ? ServerRole.Player : ServerRole.Showman;
}

const joinGame: ActionCreator<ThunkAction<void, State, DataContext, Action>> =
	(
		hostUri: string,
		gameId: number,
		userName: string,
		role: Role,
		pin: number | null,
		appDispatch: AppDispatch,
		isAutomatic: boolean,
		authorizationMode: AuthorizationMode = AuthorizationMode.None,
	) => async (
		dispatch: Dispatch<any>,
		getState: () => State,
		dataContext: DataContext,
	) => {
		appDispatch(joinGameStarted());

		try {
			const licenseAccepted = dataContext.host.isLicenseAccepted();

			if (!licenseAccepted) {
				const navigation: INavigationState = {
					path: Path.Room,
					hostUri: hostUri,
					gameId: gameId,
					role: role,
					sex: (getState() as State).settings.sex,
					password: (getState() as State).online2.password,
					isAutomatic: isAutomatic,
				};

				appDispatch(navigate({ navigation: { path: Path.AcceptLicense, callbackState: navigation }, saveState: true }));
				return;
			}

			const siHostClient = await actionCreators.connectToSIHostAsync(
				hostUri,
				dispatch,
				appDispatch,
				getState,
				dataContext,
			);

			const state = getState();
			const serverRole = getServerRole(role);

			const result = await siHostClient.joinGameAsync({
				GameId: gameId,
				UserName: userName,
				Role: serverRole,
				Sex: state.settings.sex === Sex.Male ? ServerSex.Male : ServerSex.Female,
				Password: state.online2.password,
				Pin: pin,
				AuthorizationMode: authorizationMode,
			});

			if (result !== JoinGame2Result.Success) {
				const joinError = GameErrorsHelper.getJoinErrorMessage(result);
				appDispatch(userErrorChanged(joinError ? `${localization.joinError}: ${joinError}` : localization.joinError));

				await dataContext.game.leaveGame();
				return;
			}

			await initGameAsync(dispatch, appDispatch, gameId, userName, role, isAutomatic);
			saveStateToStorage(getState()); // use state that could be changed by initGameAsync

			const navigation: INavigationState = {
				path: Path.Room,
				hostUri: hostUri,
				gameId: gameId,
				userName: userName,
				role: role,
				sex: state.settings.sex,
				password: state.online2.password,
				pin: pin ?? undefined,
				isAutomatic: false,
				authorizationMode: authorizationMode,
			};

			appDispatch(navigate({ navigation, saveState: true }));
		} catch (error) {
			appDispatch(userErrorChanged(getErrorMessage(error)));
		} finally {
			appDispatch(joinGameFinished());
			appDispatch(newGameCancel());
		}
	};

const joinByPin: ActionCreator<ThunkAction<void, State, DataContext, Action>> =
	(pin: number, userName: string, role: Role, appDispatch: AppDispatch, authorizationMode: AuthorizationMode) => async (
		_dispatch: Dispatch<any>,
		_getState: () => State,
		dataContext: DataContext,
	) => {
		// TODO: Display get game PIN progress
		const gameInfo = await dataContext.gameClient.getGameByPinAsync(pin);

		if (!gameInfo) {
			appDispatch(userErrorChanged(localization.gameNotFound));
			return;
		}

		appDispatch(joinGame(
			gameInfo.hostUri,
			gameInfo.gameId,
			userName,
			role,
			pin,
			appDispatch,
			false,
			authorizationMode
		) as unknown as UnknownAction);
	};

function createGameSettings(
	playersCount: number,
	role: Role,
	state: State,
	humanPlayerName: string,
	players: AccountSettings[],
	game: GameState,
	isSingleGame: boolean,
	showman: AccountSettings,
	viewers: AccountSettings[],
	computerAccounts: string[],
) {
	const otherPlayerCount = playersCount - (role === Role.Player ? 1 : 0);
	const humanPlayerCount = isSingleGame ? 0 : otherPlayerCount;
	const compPlayersCount = otherPlayerCount - humanPlayerCount;

	const compIndicies = [];

	for (let i = 0; i < computerAccounts.length; i++) {
		compIndicies.push(i);
	}

	for (let i = 0; i < humanPlayerCount; i++) {
		players.push({ name: Constants.ANY_NAME, isHuman: true });
	}

	for (let i = 0; i < compPlayersCount; i++) {
		const ind = Math.floor(Math.random() * compIndicies.length);
		players.push({ name: computerAccounts[compIndicies[ind]], isHuman: false });
		compIndicies.splice(ind, 1);
	}

	const gameMode = game.type;

	const ts = state.settings.appSettings.timeSettings;

	const timeSettings: ServerTimeSettings = {
		timeForChoosingQuestion: ts.timeForChoosingQuestion,
		timeForThinkingOnQuestion: ts.timeForThinkingOnQuestion,
		timeForPrintingAnswer: ts.timeForPrintingAnswer,
		timeForGivingACat: ts.timeForGivingACat,
		timeForMakingStake: ts.timeForMakingStake,
		timeForThinkingOnSpecial: ts.timeForThinkingOnSpecial,
		timeOfRound: ts.timeOfRound,
		timeForChoosingFinalTheme: ts.timeForChoosingFinalTheme,
		timeForFinalThinking: ts.timeForFinalThinking,
		timeForShowmanDecisions: ts.timeForShowmanDecisions,
		timeForRightAnswer: ts.timeForRightAnswer,
		timeForMediaDelay: 0,
		timeForBlockingButton: ts.timeForBlockingButton,
		partialImageTime: ts.partialImageTime,
		imageTime: ts.imageTime,
		buttonsAccepting: ts.buttonsAccepting,
	};

	const appSettings: ServerAppSettings = {
		timeSettings: timeSettings,
		readingSpeed: state.settings.appSettings.readingSpeed,
		falseStart: state.settings.appSettings.falseStart,
		hintShowman: state.settings.appSettings.hintShowman,
		oral: state.settings.appSettings.oral,
		oralPlayersActions: state.settings.appSettings.oralPlayersActions,
		questionWithButtonPenalty: state.settings.appSettings.questionWithButtonPenalty,
		questionForYourselfPenalty: state.settings.appSettings.questionForYourselfPenalty,
		questionForYourselfFactor: state.settings.appSettings.questionForYourselfFactor,
		questionForAllPenalty: state.settings.appSettings.questionForAllPenalty,
		validateEqualAnswersSeparately: state.settings.appSettings.validateEqualAnswersSeparately,
		managed: state.settings.appSettings.managed,
		gameMode: gameMode,
		partialText: state.settings.appSettings.partialText,
		partialImages: state.settings.appSettings.partialImages,
		playAllQuestionsInFinalRound: state.settings.appSettings.playAllQuestionsInFinalRound,
		allowEveryoneToPlayHiddenStakes: state.settings.appSettings.allowEveryoneToPlayHiddenStakes,
		displaySources: true,
		randomQuestionsBasePrice: gameMode === GameType.Simple ? 10 : 100,
		randomRoundsCount: gameMode === GameType.Simple ? 1 : 3,
		randomThemesCount: gameMode === GameType.Simple ? 5 : 6,
		culture: getFullCulture(state),
		buttonPressMode: state.settings.appSettings.buttonPressMode,
		preloadRoundContent: state.settings.appSettings.preloadRoundContent,
		useApellations: state.settings.appSettings.useApellations,
		displayAnswerOptionsOneByOne: state.settings.appSettings.displayAnswerOptionsOneByOne,
		displayAnswerOptionsLabels: state.settings.appSettings.displayAnswerOptionsLabels,
	};

	const gameSettings: GameSettings = {
		humanPlayerName: humanPlayerName,
		networkGameName: game.name.trim(),
		networkGamePassword: game.password,
		networkVoiceChat: game.voiceChat,
		isPrivate: isSingleGame,
		allowViewers: true,
		showman: showman,
		players: players,
		viewers: viewers,
		appSettings: appSettings
	};

	return gameSettings;
}

function selectContentClientBySharding(contentClients: SIContentClient[], packageInfo: PackageData): SIContentClient {
	if (contentClients.length === 0) {
		throw new Error('No content clients available');
	}

	if (contentClients.length === 1) {
		return contentClients[0]; // Only one client available, no need for sharding
	}

	// Create a deterministic identifier for the package
	// using available package data to ensure consistent sharding
	const packageIdentifier = packageInfo.data?.name ?? packageInfo.name;

	// Create a simple hash from the packageIdentifier
	let hash = 0;

	for (let i = 0; i < packageIdentifier.length; i++) {
		// Simple hash function: multiply by 31 and add character code
		hash = ((hash << 5) - hash) + packageIdentifier.charCodeAt(i);
		hash |= 0; // Convert to 32-bit integer
	}

	// Use the absolute value of the hash to select a client
	const clientIndex = Math.abs(hash) % contentClients.length;
	return contentClients[clientIndex];
}

async function getPackageInfoAsync(state: State, game: GameState, dataContext: DataContext, dispatch: AppDispatch): Promise<PackageInfo> {
	switch (game.package.type) {
		case PackageType.File:
			if (!game.package.data) {
				throw new Error('Package data not found');
			}

			const contentClient = selectContentClientBySharding(dataContext.contentClients, game.package);
			const packageInfo = await uploadPackageAsync2(contentClient, game.package.data, null, dispatch);
			return packageInfo;

		case PackageType.Folder: {
			const files = game.package.files;
			if (!files.length) {
				throw new Error(localization.packageFolderEmpty);
			}

			const file = files[Math.floor(Math.random() * files.length)];
			if (file.size > state.common.maxPackageSizeMb * 1024 * 1024) {
				throw new Error(`${localization.packageIsTooBig} (${state.common.maxPackageSizeMb} MB)`);
			}

			const folderContentClient = selectContentClientBySharding(dataContext.contentClients, { ...game.package, data: file });
			return uploadPackageAsync2(folderContentClient, file, null, dispatch);
		}

		case PackageType.SIStorage:
			if (!game.package.uri) {
				throw new Error('Package uri not found');
			}

			return {
				type: PackageType2.LibraryItem,
				uri: game.package.uri,
				contentServiceUri: null,
				secret: null,
				source: null,
			};

		case PackageType.HostManaged: {
			if (!game.package.id) {
				throw new Error('Package id not found');
			}

			// Select content client for sharding
			const hostContentClient = selectContentClientBySharding(dataContext.contentClients, game.package);

			// Try direct upload from host (bypasses web transfer for efficiency)
			if (dataContext.host.uploadPackageToContentService) {
				const packageUri = await dataContext.host.uploadPackageToContentService(
					game.package.id,
					game.package.name || 'package.siq',
					hostContentClient.options.serviceUri,
					{
						onStartUpload: () => dispatch(uploadPackageStarted()),
						onUploadProgress: (progress: number) => dispatch(uploadPackageProgress(progress)),
						onFinishUpload: () => dispatch(uploadPackageFinished()),
					}
				);

				if (packageUri) {
					return {
						type: PackageType2.Content,
						uri: packageUri,
						contentServiceUri: hostContentClient.options.serviceUri,
						secret: null,
						source: dataContext.host.getPackageSource(game.package.id) ?? null,
					};
				}

				// If direct upload returned null, fall back to the old method
				console.warn('Direct upload failed, falling back to web-based upload');
			}

			// Fallback: download to web and upload from there
			dispatch(downloadPackageStarted());

			let packageData: [File, string] | null = null;

			try {
				packageData = await dataContext.host.getPackageData(game.package.id);
			} finally {
				dispatch(downloadPackageFinished());
			}

			if (!packageData) {
				throw new Error('Package data not found');
			}

			const packageInfo2 = await uploadPackageAsync2(hostContentClient, packageData[0], packageData[1], dispatch);
			return packageInfo2;
		}

		default:
			if (dataContext.storageClients.length === 0) {
				throw new Error('Storage client not found');
			}

			const storageClient = dataContext.storageClients[0];

			const languages = await storageClient.facets.getLanguagesAsync();
			const currentLanguage = getFullCulture(state);
			const language = languages.find(l => l.code === currentLanguage);

			const randomPackageParameters: RandomPackageParameters = {
				restrictionIds: [-1],
				tagIds: [-1],
				roundCount: 2,
				tableThemeCount: 6,
				themeListThemeCount: 4,
				baseQuestionPrice: 100,
			};

			if (language) {
				randomPackageParameters.languageId = language.id;
			}

			try {
				const randomPackage = await storageClient.packages.getRandomPackageAsync(randomPackageParameters);

				if (!randomPackage || !randomPackage.directContentUri) {
					throw new Error('Random package creation error');
				}

				return {
					type: PackageType2.LibraryItem,
					uri: randomPackage.directContentUri,
					contentServiceUri: null,
					secret: null,
					source: null,
				};
			} catch (error) {
				switch ((error as SIStorageServiceError)?.errorCode) {
					case WellKnownSIStorageServiceErrorCode.PackageNotFound:
						throw new Error(localization.errorPackageNotFound);

					default:
						throw error;
				}
			}
	}
}

const createNewGame: ActionCreator<ThunkAction<void, State, DataContext, Action>> =
	(
		isSingleGame: boolean,
		appDispatch: AppDispatch,
		userName: string,
		authorizationMode: AuthorizationMode = AuthorizationMode.None,
	) => async (
		dispatch: Dispatch<any>,
		getState: () => State,
		dataContext: DataContext,
	) => {
		const state = getState();
		const trimmedUserName = userName.trim();

		if (state.online2.gameCreationProgress || state.online2.joinGameProgress) {
			return;
		}

		if (!isSingleGame && state.game.name.length === 0) {
			appDispatch(userErrorChanged(localization.gameNameMustBeSpecified));
			return;
		}

		appDispatch(gameCreationStart());

		const randomValue = dataContext.host.getRandomValue ?? getRandomValue;

		try {
			const effectiveUserName = authorizationMode !== AuthorizationMode.None && state.user.authName
				? state.user.authName
				: trimmedUserName;

			const game = isSingleGame
				? {
					...state.game,
					name: randomValue().toString(),
					password: randomValue().toString(), // protecting from anyone to join
					isShowmanHuman: false,
					humanPlayersCount: 0
				} : state.game;

			const { playersCount, role } = game;
			const me: AccountSettings = { name: effectiveUserName, isHuman: true, isMale: state.settings.sex === Sex.Male };

			let showman: AccountSettings;

			if (role === Role.Showman) {
				showman = me;
			} else if (game.isShowmanHuman) {
				showman = { name: Constants.ANY_NAME, isHuman: true };
			} else {
				showman = { name: localization.defaultShowman };
			}

			const players: AccountSettings[] = [];
			const viewers: AccountSettings[] = [];

			if (role === Role.Viewer) {
				viewers.push(me);
			} else if (role === Role.Player) {
				players.push(me);
			}

			const gameSettings = createGameSettings(
				playersCount,
				role,
				state,
				effectiveUserName,
				players,
				game,
				isSingleGame,
				showman,
				viewers,
				state.common.computerAccounts!,
			);

			const packageInfo = await getPackageInfoAsync(state, game, dataContext, dispatch);

			const gameMode2 = (() => {
				switch (gameSettings.appSettings.gameMode) {
					case GameType.Classic:
						return GameMode2.Classic;
					case GameType.Simple:
						return GameMode2.Sequential;
					case GameType.Quiz:
						return GameMode2.Quiz;
					case GameType.TurnTaking:
						return GameMode2.TurnTaking;
					default:
						throw new Error(`Unsupported game mode: ${gameSettings.appSettings.gameMode}`);
				}
			})();

			const toGameAccount = (account: AccountSettings) => ({
				name: account.name,
				type: account.isHuman ? AccountType.Human : AccountType.Bot,
				gender: account.isMale === false ? Gender.Female : Gender.Male,
				avatarUri: ''
			});

			const runGameRequest2: RunGameRequest2 = {
				roomSettings: {
					hostName: gameSettings.humanPlayerName,
					showman: toGameAccount(gameSettings.showman),
					players: gameSettings.players.map(toGameAccount),
					name: gameSettings.networkGameName,
					password: gameSettings.networkGamePassword,
					voiceChatUri: gameSettings.networkVoiceChat,
					isPrivate: gameSettings.isPrivate,
					isAutomatic: false
				},
				rulesSettings: {
					readingSpeed: gameSettings.appSettings.readingSpeed,
					falseStart: gameSettings.appSettings.falseStart,
					partialText: gameSettings.appSettings.partialText,
					partialImages: gameSettings.appSettings.partialImages,
					hideImageOnAnswerAndPause: false,
					playAllThemesInThemesRemovalRound: gameSettings.appSettings.playAllQuestionsInFinalRound,
					allowEveryoneToPlayHiddenStakes: gameSettings.appSettings.allowEveryoneToPlayHiddenStakes,
					oral: gameSettings.appSettings.oral,
					oralPlayersActions: gameSettings.appSettings.oralPlayersActions,
					managed: gameSettings.appSettings.managed,
					questionWithButtonPenalty: gameSettings.appSettings.questionWithButtonPenalty,
					questionForYourselfPenalty: gameSettings.appSettings.questionForYourselfPenalty,
					questionForAllPenalty: gameSettings.appSettings.questionForAllPenalty,
					validateEqualAnswersSeparately: gameSettings.appSettings.validateEqualAnswersSeparately,
					questionForYourselfFactor: gameSettings.appSettings.questionForYourselfFactor,
					buttonPressMode: gameSettings.appSettings.buttonPressMode,
					buttonsAcceptInterval: gameSettings.appSettings.timeSettings.buttonsAccepting,
					preloadRoundContent: gameSettings.appSettings.preloadRoundContent,
					gameMode: gameMode2,
					useAppellations: gameSettings.appSettings.useApellations,
					displayAnswerOptionsOneByOne: gameSettings.appSettings.displayAnswerOptionsOneByOne,
					displayAnswerOptionsLabels: gameSettings.appSettings.displayAnswerOptionsLabels,
					prependThemeCommentsToQuestion: state.settings.attachContentToTable, // TODO: replace with actual setting when available
					appendRightAnswerTextToComplexAnswer: state.settings.attachContentToTable, // TODO: replace with actual setting when available
				},
				timeSettings: {
					questionSelection: gameSettings.appSettings.timeSettings.timeForChoosingQuestion,
					themeSelection: gameSettings.appSettings.timeSettings.timeForChoosingFinalTheme,
					playerSelection: gameSettings.appSettings.timeSettings.timeForGivingACat,
					buttonPressing: gameSettings.appSettings.timeSettings.timeForThinkingOnQuestion,
					buttonsAccepting: gameSettings.appSettings.timeSettings.buttonsAccepting,
					answering: gameSettings.appSettings.timeSettings.timeForPrintingAnswer,
					soloAnswering: gameSettings.appSettings.timeSettings.timeForThinkingOnSpecial,
					hiddenAnswering: gameSettings.appSettings.timeSettings.timeForFinalThinking,
					stakeMaking: gameSettings.appSettings.timeSettings.timeForMakingStake,
					showmanDecision: gameSettings.appSettings.timeSettings.timeForShowmanDecisions,
					appellation: gameSettings.appSettings.timeSettings.timeForShowmanDecisions, // TODO: replace with actual appellation time when available
					round: gameSettings.appSettings.timeSettings.timeOfRound,
					buttonBlocking: gameSettings.appSettings.timeSettings.timeForBlockingButton,
					reflection: gameSettings.appSettings.timeSettings.timeForRightAnswer,
					image: gameSettings.appSettings.timeSettings.imageTime,
					partialImage: gameSettings.appSettings.timeSettings.partialImageTime,
				},
				language: gameSettings.appSettings.culture,
				packageInfo,
				computerAccounts: []
			};

			const result = await dataContext.gameClient.runGame2Async(runGameRequest2);

			saveStateToStorage(state);

			if (!result.isSuccess) {
				appDispatch(userErrorChanged(GameErrorsHelper.getMessage(result.error.code)));
			} else {
				appDispatch(passwordChanged(gameSettings.networkGamePassword));

				dispatch(joinGame(
					result.response.hostUri,
					result.response.gameId,
					effectiveUserName,
					role,
					null,
					appDispatch,
					false,
					authorizationMode,
				));
			}
		} catch (error) {
			const userError = getErrorMessage(error);
			appDispatch(userErrorChanged(userError));
		} finally {
			appDispatch(gameCreationEnd());
		}
	};

const createNewAutoGame: ActionCreator<ThunkAction<void, State, DataContext, Action>> =
	(appDispatch: AppDispatch) => async (dispatch: Dispatch<any>, getState: () => State, dataContext: DataContext) => {
		const state = getState();

		if (state.online2.gameCreationProgress || state.online2.joinGameProgress) {
			return;
		}

		appDispatch(gameCreationStart());

		try {
			const result = await dataContext.gameClient.runAutoGameAsync({
				culture: getFullCulture(state),
			});

			saveStateToStorage(state);

			if (!result.isSuccess) {
				appDispatch(userErrorChanged(GameErrorsHelper.getMessage(result.errorType)));
			} else {
				dispatch(joinGame(result.hostUri, result.gameId, state.user.login, Role.Player, null, appDispatch, true));
			}
		} catch (error) {
			appDispatch(userErrorChanged(getErrorMessage(error)));
		} finally {
			appDispatch(gameCreationEnd());
		}
	};

const onlineActionCreators = {
	joinGame,
	joinByPin,
	createNewGame,
	createNewAutoGame,
	initGameAsync,
};

export default onlineActionCreators;