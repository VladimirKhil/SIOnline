import * as React from 'react';
import { connect } from 'react-redux';
import localization from '../../../model/resources/localization';
import Role from '../../../client/models/Role';
import ServerRole from '../../../client/contracts/ServerRole';
import AuthSource from '../../../client/contracts/AuthSource';
import onlineActionCreators from '../../../state/online/onlineActionCreators';
import GameInfo from '../../../client/contracts/GameInfo';
import PersonInfo from '../../../client/contracts/PersonInfo';
import ServerGameType from '../../../client/contracts/ServerGameType';
import ProgressBar from '../../common/ProgressBar/ProgressBar';
import { getReadableTimeSpan } from '../../../utils/TimeHelpers';
import GameStage from '../../../client/contracts/GameStage';
import GameRules, { parseRulesFromString } from '../../../client/contracts/GameRules';
import Constants from '../../../model/enums/Constants';
import { AppDispatch } from '../../../state/store';
import { useAppDispatch, useAppSelector } from '../../../state/hooks';
import { passwordChanged } from '../../../state/online2Slice';
import { getLanguage } from '../../../utils/LanguageHelper';
import { validateLoginName } from '../../../utils/loginValidation';
import { userErrorChanged } from '../../../state/commonSlice';
import AuthorizationMode from '../../../client/contracts/AuthorizationMode';

import './GameInfoView.scss';
import personSvg from '../../../../assets/images/person.svg';
import personsSvg from '../../../../assets/images/persons.svg';
import folderSvg from '../../../../assets/images/folder.svg';
import timerSvg from '../../../../assets/images/timer.svg';
import AuthModeSelector from '../AuthModeSelector/AuthModeSelector';
import NameInput from '../NameInput/NameInput';
import Link from '../../common/Link/Link';

interface GameInfoViewOwnProps {
	onJoin: (hostUri: string, gameId: number, name: string, role: Role, appDispatch: AppDispatch, authorizationMode: AuthorizationMode) => void;
}

interface GameInfoViewProps extends GameInfoViewOwnProps {
	game?: GameInfo;
	showGameName: boolean;
	canJoinAsViewer: boolean;
}

const mapDispatchToProps = (dispatch: any) => ({
	onJoin: (hostUri: string, gameId: number, name: string, role: Role, appDispatch: AppDispatch, authorizationMode: AuthorizationMode) => {
		dispatch(onlineActionCreators.joinGame(hostUri, gameId, name, role, null, appDispatch, false, authorizationMode));
	}
});

const buildStage = (stage: GameStage, progressCurrent: number, progressTotal: number) => {
	switch (stage) {
		case GameStage.Created:
			return localization.created;

		case GameStage.Started:
			return localization.started;

		case GameStage.Round:
			return `${progressCurrent}/${progressTotal}`;

		case GameStage.Final:
			return localization.final;

		default:
			return localization.gameFinished;
	}
};

const buildMode = (mode: ServerGameType): string => {
	switch (mode) {
		case ServerGameType.Classic:
			return localization.rulesClassic;

		case ServerGameType.Simple:
			return localization.questionTypeSimple;

		case ServerGameType.Quiz:
			return localization.quiz;

		case ServerGameType.TurnTaking:
			return localization.turnTaking;

		default:
			return localization.rulesClassic;
	}
};

const buildRules = (rulesString: string, mode: ServerGameType): string[] => {
	const rules = parseRulesFromString(rulesString);
	const result: string[] = [];

	result.push(buildMode(mode));

	if ((rules & GameRules.FalseStart) === 0) {
		result.push(localization.nofalsestart);
	}

	if ((rules & GameRules.Oral) > 0) {
		result.push(localization.oral);
	}

	if ((rules & GameRules.IgnoreWrong) > 0) {
		result.push(localization.errorTolerant);
	}

	return result;
};

export function GameInfoView(props: GameInfoViewProps): JSX.Element {
	if (!props.game) {
		return (
			<section className="gameinfoHost">
				<div id="gameinfo" />
			</section>
		);
	}

	const appDispatch = useAppDispatch();
	const login = useAppSelector(state => state.user.login);
	const authName = useAppSelector(state => state.user.authName);
	const password = useAppSelector(state => state.online2.password);
	const joinGameProgress = useAppSelector(state => state.online2.joinGameProgress);
	const gameCreationProgress = useAppSelector(state => state.online2.gameCreationProgress);

	const [userName, setUserName] = React.useState(login);
	const [useAuth, setUseAuth] = React.useState(!!authName);

	const language = localization.getLanguage();
	const createdTime = new Date(props.game.StartTime).toLocaleString(language);

	const realStart = new Date(props.game.RealStartTime);
	const duration = realStart.getFullYear() !== 1 ? getReadableTimeSpan(Date.now() - realStart.getTime()) : '';

	const free = {
		[ServerRole.Viewer]: true,
		[ServerRole.Player]: false,
		[ServerRole.Showman]: false
	};

	let showman: PersonInfo | undefined;
	const players: PersonInfo[] = [];
	const viewers: string[] = [];

	const { Persons } = props.game;

	let freePlayers = 0;
	let totalPlayers = 0;

	for (let i = 0; i < Persons.length; i++) {
		const person = Persons[i];

		if (person.Role === ServerRole.Player) {
			totalPlayers++;
		}

		if (!person.IsOnline) {
			free[person.Role] = true;

			if (person.Role === ServerRole.Player) {
				freePlayers++;
			}
		} else if (person.Role === ServerRole.Showman) {
			showman = person;
		} else if (person.Role === ServerRole.Player) {
			players.push(person);
		} else {
			viewers.push(person.Name);
		}
	}

	const renderPersonName = (person: PersonInfo, className?: string) => {
		if (person.AuthSource !== AuthSource.Steam) {
			return person.Name;
		}

		return (
			<Link
				className={className ? `personProfileLink ${className}` : 'personProfileLink'}
				href={`https://steamcommunity.com/profiles/${person.UserId}`}
				target='_blank'
				rel='noopener noreferrer'
			>
				{person.Name}
			</Link>
		);
	};

	const canJoinAsPlayer = free[ServerRole.Player];
	const canJoinAsShowman = free[ServerRole.Showman];

	const { game } = props;

	const onNameBlur = () => {
		const validationError = validateLoginName(userName);

		if (validationError) {
			appDispatch(userErrorChanged(validationError));
			return;
		}

		// Trim the username and update if changed
		const trimmedName = userName.trim();
		if (trimmedName !== userName) {
			setUserName(trimmedName);
		}
	};

	const validateAndJoin = (role: Role) => {
		const isAuthName = useAuth && !!authName;
		const nameToUse = isAuthName ? authName : userName;

		if (!isAuthName) {
			const validationError = validateLoginName(nameToUse);

			if (validationError) {
				appDispatch(userErrorChanged(validationError));
				return;
			}
		}

		const authMode = useAuth ? AuthorizationMode.Account : AuthorizationMode.None;
		props.onJoin(game.HostUri, game.GameID, isAuthName ? nameToUse : nameToUse.trim(), role, appDispatch, authMode);
	};

	// Check if join buttons should be disabled due to validation
	const isNameInvalid = () => !useAuth && validateLoginName(userName) !== null;

	const rules = buildRules(game.Rules, game.Mode);

	const onKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === Constants.KEY_ENTER_NEW) {
			if (joinGameProgress ||
				isNameInvalid() ||
				(game.PasswordRequired && !password)) {
				return;
			}

			if (canJoinAsPlayer) {
				validateAndJoin(Role.Player);
			} else if (canJoinAsShowman) {
				validateAndJoin(Role.Showman);
			} else if (props.canJoinAsViewer) {
				validateAndJoin(Role.Viewer);
			}
		}
	};

	return (
		<section className="gameinfoHost">
			<div className="gameinfo">
				{game ? (
					<div className="innerinfo">
						{props.showGameName ? <h1 id="gameName" title={game.GameName}>{game.GameName}</h1> : null}

						<div className="maininfo">
							<dl>
								<dt><img alt='host' title={localization.host} src={personSvg} /><span>{game.Owner}</span></dt>

								<dt>
									<img alt='package' title={localization.questionPackage} src={folderSvg} />
									<span>{game.PackageName == Constants.RANDOM_PACKAGE ? localization.randomThemes : game.PackageName}</span>
								</dt>

								<div className='info__block rules'>{rules.map(name => <div className='rule' key={name}>{name}</div>)}</div>
								<div className='language' title={localization.language}>{getLanguage(game.Language)}</div>

								{showman ? (
									<div className='info__block showman'>
										<img alt='showman' title={localization.showman} src={personSvg} />
										<span style={{ marginLeft: '8px' }}>{renderPersonName(showman)}</span>
									</div>
								) : null}

								<div className='info__block players'>
									<img alt='players' title={localization.players} src={personsSvg} />
									<span>{totalPlayers - freePlayers}/{totalPlayers}</span>
									{players.map((person, i) => person.AuthSource === AuthSource.Steam
										? <React.Fragment key={i}>{renderPersonName(person, 'player')}</React.Fragment>
										: <div className='player' key={i}>{person.Name}</div>)}
								</div>

								<dt>
									<img alt='stage' title={localization.status} src={timerSvg} />
									<span>{buildStage(game.Stage, game.ProgressCurrent, game.ProgressTotal)}</span>
								</dt>								{duration.length > 0 ? (<>
									<dt></dt>
									<dd title={localization.duration}>{duration}</dd>
								</>) : (<>
									<dt></dt>
									<dd title={localization.created}>{createdTime}</dd>
								</>)}
							</dl>
						</div>

						<div className='gameInfoBlocks'>
							<div className="gameInfoBlock gameInfoBlock--name">
								<div className='gameInfoBlock__header'>
									<span>{localization.name}</span>
									{authName ? <AuthModeSelector useAuth={useAuth} setUseAuth={setUseAuth} /> : null}
								</div>

								<NameInput
									useAuth={useAuth}
									joinGameProgress={joinGameProgress}
									authName={authName}
									userName={userName}
									onKeyDown={onKeyPress}
									onNameBlur={onNameBlur}
									setName={setUserName}
									className='gameInfoBlock__input'
								/>
							</div>

							{game.PasswordRequired ? (
								<div className="gameInfoBlock">
									<div className='gameInfoBlock__header'>
										<span>{localization.roomPassword}</span>
									</div>

									<input
										type="password"
										autoComplete='new-password'
										aria-label='Secret code'
										className='gameInfoBlock__input'
										disabled={joinGameProgress}
										value={password}
										onChange={e => appDispatch(passwordChanged(e.target.value))}
										onKeyPress={onKeyPress}
									/>
								</div>
							) : null}
						</div>

						<div className="actions">
							<div id="actionsHost">
								<button
									type="button"
									className="join standard"
									onClick={() => validateAndJoin(Role.Showman)}
									title={localization.joinAsShowmanHint}
									disabled={joinGameProgress ||
										gameCreationProgress ||
										isNameInvalid() ||
										(game.PasswordRequired && !password) ||
										!canJoinAsShowman}
								>
									{localization.joinAsShowman}
								</button>

								<button
									type="button"
									className="join standard"
									onClick={() => validateAndJoin(Role.Player)}
									title={localization.joinAsPlayerHint}
									disabled={joinGameProgress ||
										gameCreationProgress ||
										isNameInvalid() ||
										(game.PasswordRequired && !password) ||
										!canJoinAsPlayer}
								>
									{localization.joinAsPlayer}
								</button>

								<button
									type="button"
									className="join standard"
									onClick={() => validateAndJoin(Role.Viewer)}
									title={localization.joinAsViewerHint}
									disabled={joinGameProgress ||
										gameCreationProgress ||
										isNameInvalid() ||
										(game.PasswordRequired && !password) ||
										!props.canJoinAsViewer}
								>
									{localization.joinAsViewer}
								</button>
							</div>
						</div>
					</div>
				) : null}

				{joinGameProgress ? <div className="joinGameProgress"><ProgressBar isIndeterminate /></div> : null}
			</div>
		</section>
	);
}

export default connect(null, mapDispatchToProps)(GameInfoView);
