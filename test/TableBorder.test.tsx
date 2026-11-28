/** @jest-environment jsdom */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { TableBorder } from '../src/components/gameTable/TableBorder/TableBorder';
import room2Reducer, { pauseTimer, resumeTimer, runTimer, timerMaximumChanged } from '../src/state/room2Slice';
import State, { initialState } from '../src/state/State';

describe('answering timer border', () => {
	let container: HTMLDivElement;
	const runPressTimer = () => runTimer({ timerIndex: 1, maximumTime: 100, runByUser: false });

	beforeEach(() => {
		container = document.createElement('div');
		document.body.appendChild(container);
	});

	afterEach(() => {
		ReactDOM.unmountComponentAtNode(container);
		container.remove();
	});

	it('restarts all border animations on consecutive starts without replacing the content', () => {
		const store = createStore((state: State = initialState, action) => ({
			...state,
			room2: room2Reducer(state.room2, action),
		}));

		act(() => {
			ReactDOM.render(
				<Provider store={store}><TableBorder canTry><span>Question</span></TableBorder></Provider>,
				container
			);
			store.dispatch(runPressTimer());
		});

		const borders = Array.from(container.querySelectorAll('.animate'));
		const content = container.querySelector('span');
		expect(borders).toHaveLength(4);

		act(() => { store.dispatch(runPressTimer()); });

		const restartedBorders = Array.from(container.querySelectorAll('.animate'));
		expect(restartedBorders).toHaveLength(4);
		restartedBorders.forEach((border, index) => expect(border).not.toBe(borders[index]));
		expect(container.querySelector('span')).toBe(content);

		act(() => {
			store.dispatch(timerMaximumChanged({ timerIndex: 1, maximumTime: 120 }));
			store.dispatch(runTimer({ timerIndex: 2, maximumTime: 100, runByUser: false }));
		});
		expect(Array.from(container.querySelectorAll('.animate'))).toEqual(restartedBorders);

		act(() => { store.dispatch(pauseTimer({ timerIndex: 1, currentTime: 40, pausedByUser: false })); });
		expect(container.querySelector('.topBorder')).toBe(restartedBorders[0]);
		expect(parseFloat((container.querySelector('.topBorder') as HTMLElement).style.width)).toBeCloseTo(200 / 3);
		expect(container.querySelectorAll('.animate')).toHaveLength(0);

		act(() => { store.dispatch(resumeTimer({ timerIndex: 1, runByUser: false })); });
		expect(Array.from(container.querySelectorAll('.animate'))).toEqual(restartedBorders);
	});
});
