const { Chess } = require('chess.js');

// Helper functions for Yukichessmaster-Beta
// Helper function to find king square
function findKingSquare(game, color) {
  const board = game.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type === 'k' && piece.color === color) {
        return String.fromCharCode(97 + col) + (8 - row);
      }
    }
  }
  return null;
}

// Get piece values
function getPieceValue(pieceType) {
  const values = { 'p': 100, 'n': 320, 'b': 330, 'r': 500, 'q': 900, 'k': 20000 };
  return values[pieceType.toLowerCase()] || 0;
}

// Count pieces on board
function countPieces(board, pieceType) {
  let count = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type.toLowerCase() === pieceType.toLowerCase()) {
        count++;
      }
    }
  }
  return count;
}

// Find piece square
function findPieceSquare(board, pieceType) {
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type.toLowerCase() === pieceType.toLowerCase()) {
        return { row, col };
      }
    }
  }
  return null;
}

// Count attackers on a square
function countAttackers(game, square, byColor) {
  const moves = game.moves({ verbose: true });
  return moves.filter(move => move.to === square && game.get(move.from).color === byColor).length;
}

// Check if move is forward (aggressive)
function isForwardMove(move, color) {
  const fromRank = 8 - parseInt(move.from[1]);
  const toRank = 8 - parseInt(move.to[1]);

  if (color === 'w') {
    return toRank > fromRank; // Moving up the board
  } else {
    return toRank < fromRank; // Moving up the board (black's perspective)
  }
}

// Check if piece is in starting position
function isStartingPosition(game, square) {
  const board = game.board();
  const col = square.charCodeAt(0) - 97;
  const row = 8 - parseInt(square[1]);
  const piece = board[row][col];

  if (!piece) return false;

  // Knights
  if (piece.type === 'n') {
    return (piece.color === 'w' && row === 7 && (col === 1 || col === 6)) ||
           (piece.color === 'b' && row === 0 && (col === 1 || col === 6));
  }

  // Bishops
  if (piece.type === 'b') {
    return (piece.color === 'w' && row === 7 && (col === 2 || col === 5)) ||
           (piece.color === 'b' && row === 0 && (col === 2 || col === 5));
  }

  return false;
}

// Classify move types
function classifyMove(game, move, color) {
  if (move.captured) {
    const capturedValue = getPieceValue(move.captured);
    const movingValue = getPieceValue(move.piece);
    if (capturedValue >= movingValue) return 'good_capture';
    if (capturedValue >= movingValue * 0.8) return 'equal_capture';
    return 'bad_capture';
  }

  if (move.promotion) return 'promotion';

  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  if (gameCopy.inCheck()) return 'check';
  if (gameCopy.isCheckmate()) return 'checkmate';

  // Check for castling
  if (move.flags && move.flags.includes('k')) return 'castling';

  // Check for center control
  if (['d4', 'd5', 'e4', 'e5'].includes(move.to)) return 'center_control';

  // Check for development
  if (['n', 'N', 'b', 'B'].includes(move.piece) && isStartingPosition(game, move.from)) {
    return 'development';
  }

  return 'positional';
}

module.exports = {
  findKingSquare,
  getPieceValue,
  countPieces,
  findPieceSquare,
  countAttackers,
  isForwardMove,
  isStartingPosition,
  classifyMove
};
