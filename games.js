// The list of games. To add a game:
// 1. Make its page in this folder, for example dots.html.
// 2. Add one entry below. The Games page builds its buttons and connections from this list.
//
// key: a short name used inside the code.
// name: the button title.
// file: the game's page.
// local: the text under the button for playing on one device. Leave it out if the game has no one-device mode.
// online: the text under the button for playing with a friend. Leave it out if the game is not online.
// rematchMsg: the message that tells the other player to start again. Leave it out if the game has no rematch.
const GAMES = [
  { key: 'ttt', name: 'Tic Tac Toe', file: 'tictactoe.html', local: 'two people take turns on this device', online: 'two players, with your friend online', rematchMsg: 'reset' },
  { key: 'rps', name: 'Rock Paper Scissors', file: 'rps.html', local: 'two people take turns on this device', online: 'two players, with your friend online', rematchMsg: 'rematch' },
  { key: 'boxhead', name: 'Boxhead', file: 'boxhead-room.html', online: 'one player, or co-op with your friend' }
];
