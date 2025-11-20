// Socket.IO connection with fallback for environments without WebSocket support
let socket;
try {
    socket = io();
} catch (error) {
    console.warn('Socket.IO not available - running in demo mode');
    socket = null;
}
let selectedSquare = null;
let possibleMoves = [];
let playerColor = 'w';
let gameMode = 'human';
let currentBoard = null;
let moveHistory = [];
let pieceStyle = 'classic';
let currentTurn = 'w';
let lastMove = null;
let currentHint = null;

// Chess piece Unicode symbols - Classic style
const pieces = {
    'k': '♚', 'q': '♛', 'r': '♜', 'b': '♝', 'n': '♞', 'p': '♟',  // Black pieces
    'K': '♔', 'Q': '♕', 'R': '♖', 'B': '♗', 'N': '♘', 'P': '♙'   // White pieces
};

// Modern style using HTML symbols and CSS styling
const piecesModern = {
    'k': '<span class="piece-modern black">♚</span>', 
    'q': '<span class="piece-modern black">♛</span>', 
    'r': '<span class="piece-modern black">♜</span>', 
    'b': '<span class="piece-modern black">♝</span>', 
    'n': '<span class="piece-modern black">♞</span>', 
    'p': '<span class="piece-modern black">♟</span>',
    'K': '<span class="piece-modern white">♔</span>', 
    'Q': '<span class="piece-modern white">♕</span>', 
    'R': '<span class="piece-modern white">♖</span>', 
    'B': '<span class="piece-modern white">♗</span>', 
    'N': '<span class="piece-modern white">♘</span>', 
    'P': '<span class="piece-modern white">♙</span>'
};

// Alternative style using text-based pieces
const piecesText = {
    'k': 'K', 'q': 'Q', 'r': 'R', 'b': 'B', 'n': 'N', 'p': 'P',  // Black pieces (lowercase in display)
    'K': 'K', 'Q': 'Q', 'R': 'R', 'B': 'B', 'N': 'N', 'P': 'P'   // White pieces
};

// 3D-styled pieces using CSS
const pieces3D = {
    'k': '<div class="piece-3d black">♚</div>', 
    'q': '<div class="piece-3d black">♛</div>', 
    'r': '<div class="piece-3d black">♜</div>', 
    'b': '<div class="piece-3d black">♝</div>', 
    'n': '<div class="piece-3d black">♞</div>', 
    'p': '<div class="piece-3d black">♟</div>',
    'K': '<div class="piece-3d white">♔</div>', 
    'Q': '<div class="piece-3d white">♕</div>', 
    'R': '<div class="piece-3d white">♖</div>', 
    'B': '<div class="piece-3d white">♗</div>', 
    'N': '<div class="piece-3d white">♘</div>', 
    'P': '<div class="piece-3d white">♙</div>'
};

// Initialize the chess board
function createBoard() {
    const board = document.getElementById('chessBoard');
    board.innerHTML = '';

    // Add SVG for arrows
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.style.position = 'absolute';
    svg.style.top = '0';
    svg.style.left = '0';
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.pointerEvents = 'none';
    svg.style.zIndex = '10';
    
    // Define arrow markers
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    
    // Yellow arrow for last move
    const yellowMarker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    yellowMarker.setAttribute('id', 'arrowhead-yellow');
    yellowMarker.setAttribute('markerWidth', '10');
    yellowMarker.setAttribute('markerHeight', '7');
    yellowMarker.setAttribute('refX', '9');
    yellowMarker.setAttribute('refY', '3.5');
    yellowMarker.setAttribute('orient', 'auto');
    const yellowPath = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    yellowPath.setAttribute('points', '0 0, 10 3.5, 0 7');
    yellowPath.setAttribute('fill', '#f59e0b');
    yellowMarker.appendChild(yellowPath);
    
    // Brown arrow for hints
    const brownMarker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    brownMarker.setAttribute('id', 'arrowhead-brown');
    brownMarker.setAttribute('markerWidth', '10');
    brownMarker.setAttribute('markerHeight', '7');
    brownMarker.setAttribute('refX', '9');
    brownMarker.setAttribute('refY', '3.5');
    brownMarker.setAttribute('orient', 'auto');
    const brownPath = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    brownPath.setAttribute('points', '0 0, 10 3.5, 0 7');
    brownPath.setAttribute('fill', '#8b4513');
    brownMarker.appendChild(brownPath);
    
    defs.appendChild(yellowMarker);
    defs.appendChild(brownMarker);
    svg.appendChild(defs);
    
    board.appendChild(svg);

    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            const square = document.createElement('div');
            square.className = 'square ' + ((row + col) % 2 === 0 ? 'light' : 'dark');
            square.dataset.position = String.fromCharCode(97 + col) + (8 - row);
            square.addEventListener('click', handleSquareClick);
            board.appendChild(square);
        }
    }
}

// Render the current board state
function renderBoard(board, playerColor = 'w') {
    currentBoard = board;
    const squares = document.querySelectorAll('.square');

    squares.forEach(square => {
        const pos = square.dataset.position;
        const file = pos.charCodeAt(0) - 97;
        const rank = 8 - parseInt(pos[1]);

        let piece = null;
        if (board[rank] && board[rank][file]) {
            piece = board[rank][file];
        }

        if (piece) {
            // Handle chess.js piece format: {type: 'p', color: 'w'}
            const pieceKey = piece.color === 'w' ? piece.type.toUpperCase() : piece.type.toLowerCase();
            let pieceHTML = '';
            
            if (pieceStyle === 'modern') {
                pieceHTML = piecesModern[pieceKey] || '';
            } else if (pieceStyle === '3d') {
                pieceHTML = pieces3D[pieceKey] || '';
            } else if (pieceStyle === 'text') {
                const pieceText = piecesText[pieceKey] || '';
                const colorClass = piece.color === 'w' ? 'white' : 'black';
                pieceHTML = `<span class="piece-text ${colorClass}">${pieceText}</span>`;
            } else {
                pieceHTML = `<span class="chess-piece">${pieces[pieceKey] || ''}</span>`;
            }
            
            square.innerHTML = pieceHTML;
        } else {
            square.innerHTML = '';
        }
        square.classList.remove('selected', 'highlight');

        // Flip board if player is black
        if (playerColor === 'b') {
            const row = 7 - rank;
            const col = 7 - file;
            square.style.order = row * 8 + col;
        } else {
            square.style.order = '';
        }
    });
}

// Handle square clicks
function handleSquareClick(event) {
    const square = event.target;
    const position = square.dataset.position;

    // Don't allow moves if it's not the player's turn (in AI mode)
    if (gameMode === 'ai' && currentTurn !== playerColor) {
        return;
    }

    if (selectedSquare === position) {
        // Deselect
        selectedSquare = null;
        clearHighlights();
        return;
    }

    if (selectedSquare) {
        // Try to make a move
        if (possibleMoves.includes(position)) {
            makeMove(selectedSquare, position);
        } else {
            // Select new square (only if there's a piece of the current player)
            const file = position.charCodeAt(0) - 97;
            const rank = 8 - parseInt(position[1]);
            const piece = currentBoard && currentBoard[rank] && currentBoard[rank][file];
            
            if (piece && piece.color === currentTurn) {
                selectSquare(position);
            } else {
                // Clear selection if clicking on empty square or opponent piece
                selectedSquare = null;
                clearHighlights();
            }
        }
    } else {
        // Select square only if there's a piece of the current player
        const file = position.charCodeAt(0) - 97;
        const rank = 8 - parseInt(position[1]);
        const piece = currentBoard && currentBoard[rank] && currentBoard[rank][file];
        
        if (piece && piece.color === currentTurn) {
            selectSquare(position);
        }
    }
}

// Select a square and show possible moves
function selectSquare(position) {
    selectedSquare = position;
    clearHighlights();

    // Highlight selected square
    const square = document.querySelector(`[data-position="${position}"]`);
    if (square) {
        square.classList.add('selected');
    }

    // Request possible moves from server
    socket.emit('getPossibleMoves', { square: position });
}

// Clear all highlights
function clearHighlights() {
    document.querySelectorAll('.square').forEach(square => {
        square.classList.remove('selected', 'highlight', 'hint-from', 'hint-to');
    });
    clearArrows('hint');
}

// Clear move indicators
function clearMoveIndicators() {
    document.querySelectorAll('.square').forEach(square => {
        square.classList.remove('last-move-from', 'last-move-to');
    });
    clearArrows('last-move');
}

// Clear arrows
function clearArrows(type) {
    const svg = document.querySelector('#chessBoard svg');
    if (svg) {
        const arrows = svg.querySelectorAll(`.move-arrow.${type}`);
        arrows.forEach(arrow => arrow.remove());
    }
}

// Draw arrow between squares
function drawArrow(fromSquare, toSquare, type) {
    const svg = document.querySelector('#chessBoard svg');
    if (!svg) return;

    const fromElement = document.querySelector(`[data-position="${fromSquare}"]`);
    const toElement = document.querySelector(`[data-position="${toSquare}"]`);
    
    if (!fromElement || !toElement) return;

    const boardRect = document.getElementById('chessBoard').getBoundingClientRect();
    const fromRect = fromElement.getBoundingClientRect();
    const toRect = toElement.getBoundingClientRect();

    const fromX = (fromRect.left + fromRect.right) / 2 - boardRect.left;
    const fromY = (fromRect.top + fromRect.bottom) / 2 - boardRect.top;
    const toX = (toRect.left + toRect.right) / 2 - boardRect.left;
    const toY = (toRect.top + toRect.bottom) / 2 - boardRect.top;

    // Calculate arrow end point (slightly before the center to avoid overlapping with piece)
    const angle = Math.atan2(toY - fromY, toX - fromX);
    const arrowEndX = toX - Math.cos(angle) * 20;
    const arrowEndY = toY - Math.sin(angle) * 20;

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', fromX);
    line.setAttribute('y1', fromY);
    line.setAttribute('x2', arrowEndX);
    line.setAttribute('y2', arrowEndY);
    line.classList.add('move-arrow', type);

    svg.appendChild(line);
}

// Show last move indicators
function showLastMove(move) {
    if (!move) return;
    
    clearMoveIndicators();
    
    const fromSquare = document.querySelector(`[data-position="${move.from}"]`);
    const toSquare = document.querySelector(`[data-position="${move.to}"]`);
    
    if (fromSquare) fromSquare.classList.add('last-move-from');
    if (toSquare) toSquare.classList.add('last-move-to');
    
    drawArrow(move.from, move.to, 'last-move');
}

// Show hint with enhanced display
function showHint(hint) {
    clearHighlights();
    currentHint = hint;

    const fromSquare = document.querySelector(`[data-position="${hint.from}"]`);
    const toSquare = document.querySelector(`[data-position="${hint.to}"]`);

    if (fromSquare) fromSquare.classList.add('hint-from');
    if (toSquare) toSquare.classList.add('hint-to');

    drawArrow(hint.from, hint.to, 'hint');

    // Clear hint after 8 seconds (longer for detailed analysis)
    setTimeout(() => {
        clearHighlights();
        currentHint = null;
    }, 8000);
}

// Display hint analysis information
function displayHintInfo(data) {
    const infoDiv = document.getElementById('hintInfo') || createHintInfoDiv();

    const moveTypeText = getMoveTypeText(data.moveType);
    const probabilityPercent = Math.round(data.probability * 100);

    const perspectiveText = gameMode === 'ai' ?
        (currentTurn === playerColor ? 'Your best move' : 'AI would play') :
        gameMode === 'ai-vs-ai' ? 'AI recommendation' :
        'Strategic suggestion';

    const instantIndicator = data.thinkingTime === 0 ? '<div class="hint-instant">⚡ INSTANT RESPONSE</div>' : '';
    const predictedInfo = data.predictedOpponent ?
      `<div class="hint-prediction">🔮 Predicted opponent: ${data.predictedOpponent.from}-${data.predictedOpponent.to}</div>` : '';

    infoDiv.innerHTML = `
        <div class="hint-analysis">
            ${instantIndicator}
            <div class="hint-perspective">🎯 ${perspectiveText} (${currentTurn === 'w' ? 'White' : 'Black'})</div>
            <div class="hint-time">🤔 Thinking time: ${data.thinkingTime}ms</div>
            <div class="hint-type">🎯 Move type: ${moveTypeText}</div>
            <div class="hint-probability">📊 Confidence: ${probabilityPercent}%</div>
            <div class="hint-evaluation">💡 Evaluation: ${data.evaluation > 0 ? '+' : ''}${Math.round(data.evaluation)}</div>
            ${predictedInfo}
        </div>
    `;

    infoDiv.style.display = 'block';

    // Hide after hint clears
    setTimeout(() => {
        infoDiv.style.display = 'none';
    }, 8000);
}

// Create hint info display div
function createHintInfoDiv() {
    const div = document.createElement('div');
    div.id = 'hintInfo';
    div.style.cssText = `
        position: fixed;
        top: 10px;
        right: 10px;
        background: rgba(0, 0, 0, 0.8);
        color: white;
        padding: 15px;
        border-radius: 8px;
        font-family: Arial, sans-serif;
        font-size: 14px;
        z-index: 1000;
        display: none;
        max-width: 250px;
    `;
    document.body.appendChild(div);
    return div;
}

// Update player profiles based on game mode and color
function updatePlayerProfiles(gameMode, playerColor) {
    const whitePlayerName = document.getElementById('whitePlayerName');
    const blackPlayerName = document.getElementById('blackPlayerName');
    const whiteAvatar = document.getElementById('whitePlayer').querySelector('.player-avatar');
    const blackAvatar = document.getElementById('blackPlayer').querySelector('.player-avatar');

    if (gameMode === 'ai') {
        if (playerColor === 'w') {
            whitePlayerName.textContent = 'You (White)';
            blackPlayerName.textContent = 'Yukichessmaster-Beta';
            whiteAvatar.textContent = '👤';
            blackAvatar.textContent = '🤖';
        } else {
            whitePlayerName.textContent = 'Yukichessmaster-Beta';
            blackPlayerName.textContent = 'You (Black)';
            whiteAvatar.textContent = '🤖';
            blackAvatar.textContent = '👤';
        }
    } else if (gameMode === 'ai-vs-ai') {
        whitePlayerName.textContent = 'Yukichessmaster-Beta (White)';
        blackPlayerName.textContent = 'Yukichessmaster-Beta (Black)';
        whiteAvatar.textContent = '🤖';
        blackAvatar.textContent = '🤖';
    } else if (gameMode === 'human-human') {
        whitePlayerName.textContent = 'Player 1 (White)';
        blackPlayerName.textContent = 'Player 2 (Black)';
        whiteAvatar.textContent = '👤';
        blackAvatar.textContent = '👤';
    }
}

// Reset captured pieces display
function resetCapturedPieces() {
    document.getElementById('whiteCaptured').innerHTML = '';
    document.getElementById('blackCaptured').innerHTML = '';
}

// Update captured pieces display
function updateCapturedPieces(board, lastMove) {
    if (!lastMove || !lastMove.captured) return;

    const capturedPiece = lastMove.captured;
    const capturingColor = lastMove.color; // The color that made the capture

    // Determine who captured what
    // If white captured, it goes in whiteCaptured (black's pieces that were captured by white)
    // If black captured, it goes in blackCaptured (white's pieces that were captured by black)

    const capturedContainer = capturingColor === 'w' ? document.getElementById('whiteCaptured') : document.getElementById('blackCaptured');

    // Add the captured piece to the display
    const pieceElement = document.createElement('div');
    pieceElement.className = 'captured-piece';
    pieceElement.textContent = getPieceSymbol(capturedPiece, capturingColor === 'w' ? 'b' : 'w');
    capturedContainer.appendChild(pieceElement);
}

// Update hint button text based on game mode and instant response availability
function updateHintButtonText(mode) {
    const hintBtn = document.getElementById('hintBtn');

    // Check if instant response is available (simplified check - in real implementation would query server)
    const hasInstantResponse = Math.random() < 0.3; // Placeholder - would check actual prepared responses

    const buttonTexts = {
        'ai': hasInstantResponse ? '⚡ Instant Hint' : '💡 Hint',
        'ai-vs-ai': hasInstantResponse ? '⚡ Instant AI Hint' : '👀 AI Hint',
        'human-human': hasInstantResponse ? '⚡ Instant Analysis' : '🎯 Analysis'
    };

    hintBtn.textContent = buttonTexts[mode] || '💡 Hint';
}

// Get piece symbol for display
function getPieceSymbol(pieceType, color) {
    const symbols = {
        'p': color === 'w' ? '♙' : '♟',
        'r': color === 'w' ? '♖' : '♜',
        'n': color === 'w' ? '♘' : '♞',
        'b': color === 'w' ? '♗' : '♝',
        'q': color === 'w' ? '♕' : '♛',
        'k': color === 'w' ? '♔' : '♚'
    };
    return symbols[pieceType.toLowerCase()] || pieceType;
}

// Get human-readable move type text
function getMoveTypeText(moveType) {
    const typeMap = {
        'tactical': '⚡ Tactical Opportunity',
        'free_capture': '🆓 Free Capture',
        'winning_capture': '💰 Winning Exchange',
        'checkmate': '👑 Checkmate!',
        'safe_check': '♔ Safe Check',
        'queen_capture': '👸 Queen Capture',
        'major_capture': '🎯 Major Capture',
        'good_capture': '✅ Good Capture',
        'equal_capture': '⚖️ Equal Exchange',
        'bad_capture': '❌ Bad Capture',
        'promotion': '⬆️ Promotion',
        'castling': '🏰 Castling',
        'center_control': '🎪 Center Control',
        'development': '🚀 Development',
        'positional': '📈 Positional'
    };
    return typeMap[moveType] || moveType;
}

// Start visual countdown timer for hint thinking
function startHintTimer() {
    const timerDiv = document.getElementById('hintTimer') || createHintTimerDiv();
    let timeLeft = 3; // 3 seconds for hints (matches server)

    timerDiv.style.display = 'block';
    timerDiv.textContent = `🤔 Thinking... ${timeLeft}s`;

    const countdown = setInterval(() => {
        timeLeft--;
        if (timeLeft > 0) {
            timerDiv.textContent = `🤔 Thinking... ${timeLeft}s`;
        } else {
            timerDiv.textContent = '⏳ Finalizing analysis...';
        }
    }, 1000);

    // Clear timer when hint arrives
    const clearTimer = () => {
        clearInterval(countdown);
        timerDiv.textContent = '✅ Analysis Complete!';
        setTimeout(() => {
            timerDiv.style.display = 'none';
        }, 1500);
    };

    // Listen for hint response to clear timer
    const hintListener = (data) => {
        clearTimer();
        socket.off('moveHint', hintListener);
    };

    socket.once('moveHint', hintListener);

    // Fallback: clear after 10 seconds
    setTimeout(clearTimer, 10000);
}

// Create hint timer display div
function createHintTimerDiv() {
    const div = document.createElement('div');
    div.id = 'hintTimer';
    div.style.cssText = `
        position: fixed;
        top: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(33, 150, 243, 0.9);
        color: white;
        padding: 15px 25px;
        border-radius: 25px;
        font-family: Arial, sans-serif;
        font-size: 18px;
        font-weight: bold;
        z-index: 1000;
        display: none;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        animation: pulse 1s infinite;
    `;

    // Add CSS animation
    const style = document.createElement('style');
    style.textContent = `
        @keyframes pulse {
            0% { transform: translateX(-50%) scale(1); }
            50% { transform: translateX(-50%) scale(1.05); }
            100% { transform: translateX(-50%) scale(1); }
        }
    `;
    document.head.appendChild(style);

    document.body.appendChild(div);
    return div;
}

// Make a move
function makeMove(from, to) {
    if (socket) {
        socket.emit('makeMove', { from, to });
    } else {
        // Demo mode - show message that moves aren't functional
        const statusMessage = document.querySelector('.status-message');
        if (statusMessage) {
            statusMessage.textContent = '🎯 Demo Mode: Move validation requires server. Deploy to Railway/Heroku for full gameplay!';
            statusMessage.style.background = '#ff6b35';
        }
        // Clear selection
        selectedSquare = null;
        clearHighlights();
    }
}

// Update game status
function updateGameStatus(status, turn) {
    const statusDiv = document.getElementById('gameStatus');
    const turnDiv = document.getElementById('turnIndicator');

    if (status.isGameOver) {
        if (status.result === 'checkmate') {
            statusDiv.textContent = turn === 'w' ? 'Black wins by checkmate!' : 'White wins by checkmate!';
        } else if (status.result === 'stalemate') {
            statusDiv.textContent = 'Game ended in stalemate!';
        } else if (status.result === 'draw') {
            statusDiv.textContent = 'Game ended in a draw!';
        }
        statusDiv.style.background = '#ffcccc';
    } else {
        statusDiv.textContent = status.inCheck ? 'Check!' : 'Game in progress';
        statusDiv.style.background = status.inCheck ? '#ffcccc' : '#f8f9fa';
    }

    const isPlayerTurn = (gameMode !== 'ai') || (turn === playerColor);
    turnDiv.textContent = `Current turn: ${turn === 'w' ? 'White' : 'Black'}`;
    
    if (gameMode === 'ai') {
        turnDiv.textContent += isPlayerTurn ? ' (Your turn)' : ' (AI thinking...)';
        turnDiv.style.color = isPlayerTurn ? '#28a745' : '#dc3545';
    } else {
        turnDiv.style.color = '#333';
    }
}

// Update move history
function updateMoveHistory(move) {
    if (move) {
        moveHistory.push(move);
        const moveList = document.getElementById('moveList');
        moveList.innerHTML = '';

        for (let i = 0; i < moveHistory.length; i += 2) {
            const movePair = document.createElement('div');
            const moveNumber = Math.floor(i / 2) + 1;
            movePair.innerHTML = `<strong>${moveNumber}.</strong> ${moveHistory[i] || ''} ${moveHistory[i + 1] || ''}`;
            moveList.appendChild(movePair);
        }

        // Scroll to bottom
        moveList.scrollTop = moveList.scrollHeight;
    }
}

// Event listeners
document.getElementById('newGameBtn').addEventListener('click', () => {
    gameMode = document.getElementById('gameMode').value;
    playerColor = document.getElementById('playerColor').value;
    pieceStyle = document.getElementById('pieceStyle').value;

    // Update player profiles
    updatePlayerProfiles(gameMode, playerColor);

    // Reset captured pieces
    resetCapturedPieces();

    // Update hint button text based on game mode
    updateHintButtonText(gameMode);

    if (socket) {
        socket.emit('newGame', { playerColor, gameMode });
    } else {
        // Demo mode - show message
        const statusMessage = document.querySelector('.status-message');
        if (statusMessage) {
            statusMessage.textContent = '🎯 Demo Mode: Full gameplay requires Socket.IO. Deploy to Railway/Heroku!';
            statusMessage.style.background = '#ff6b35';
        }
        // Render starting position
        renderBoard(startingPosition, playerColor);
        currentBoard = startingPosition;
    }

    moveHistory = [];
    document.getElementById('moveList').innerHTML = '';
});

// Piece style change listener
document.getElementById('pieceStyle').addEventListener('change', () => {
    pieceStyle = document.getElementById('pieceStyle').value;
    if (currentBoard) {
        renderBoard(currentBoard, playerColor);
    }
});

document.getElementById('resetBtn').addEventListener('click', () => {
    if (socket) {
        socket.emit('resetGame');
    } else {
        // Demo mode - reset to starting position
        renderBoard(startingPosition, playerColor);
        currentBoard = startingPosition;
        const statusMessage = document.querySelector('.status-message');
        if (statusMessage) {
            statusMessage.textContent = '♟️ Board reset to starting position (Demo Mode)';
            statusMessage.style.background = '#4CAF50';
        }
    }
    moveHistory = [];
    document.getElementById('moveList').innerHTML = '';
});

document.getElementById('flipBoardBtn').addEventListener('click', () => {
    if (socket) {
        socket.emit('changeBoard');
    } else {
        // Demo mode - flip board orientation
        playerColor = playerColor === 'w' ? 'b' : 'w';
        if (currentBoard) {
            renderBoard(currentBoard, playerColor);
        }
        const statusMessage = document.querySelector('.status-message');
        if (statusMessage) {
            statusMessage.textContent = `🔄 Board flipped to ${playerColor === 'w' ? 'White' : 'Black'} perspective (Demo Mode)`;
            statusMessage.style.background = '#2196F3';
        }
    }
});

// Prevent multiple hint requests
let hintInProgress = false;

document.getElementById('hintBtn').addEventListener('click', () => {
    if (!socket) {
        // Demo mode - show hint not available message
        const statusMessage = document.querySelector('.status-message');
        if (statusMessage) {
            statusMessage.textContent = '💭 Hints require server connection. Deploy to Railway/Heroku for full AI features!';
            statusMessage.style.background = '#ff9800';
        }
        return;
    }

    // Prevent multiple hint requests
    if (hintInProgress) {
        return;
    }

    // Hints available in ALL game modes with full AI intelligence!
    // - Human vs AI: Get strategic advice for your moves
    // - Human vs Human: Get objective analysis of positions
    // - AI vs AI: Watch what the AI would do in any position

    hintInProgress = true;
    const hintBtn = document.getElementById('hintBtn');

    // Dynamic button text based on game mode
    const buttonTexts = {
        'ai': '🤖 AI Analyzing...',
        'ai-vs-ai': '👀 AI Perspective...',
        'human-human': '🎯 Strategic Analysis...'
    };

    hintBtn.disabled = true;
    hintBtn.textContent = buttonTexts[gameMode] || '💡 Analyzing...';

    // Start countdown timer
    startHintTimer();

    socket.emit('getHint');
});

// Socket event handlers
socket.on('gameState', (data) => {
    currentTurn = data.turn;
    renderBoard(data.board, playerColor);
    updateGameStatus({
        isGameOver: data.isGameOver,
        result: data.result,
        inCheck: data.fen.includes('+')
    }, data.turn);

    if (data.lastMove) {
        lastMove = data.lastMove;
        updateMoveHistory(`${data.lastMove.from}-${data.lastMove.to}`);
        showLastMove(data.lastMove);

        // Update captured pieces
        updateCapturedPieces(data.board, data.lastMove);
    }

    // Clear selection after move
    selectedSquare = null;
    possibleMoves = [];
    clearHighlights();
});

socket.on('boardOrientation', (data) => {
    playerColor = data.playerColor;
    if (currentBoard) {
        renderBoard(currentBoard, playerColor);
    }
});

socket.on('possibleMoves', (data) => {
    possibleMoves = data.moves;
    
    // Highlight possible move squares
    possibleMoves.forEach(move => {
        const square = document.querySelector(`[data-position="${move}"]`);
        if (square) {
            square.classList.add('highlight');
        }
    });
});

socket.on('moveHint', (data) => {
    // Reset hint button state
    hintInProgress = false;
    const hintBtn = document.getElementById('hintBtn');
    hintBtn.disabled = false;

    // Dynamic reset text based on game mode
    const resetTexts = {
        'ai': '💡 Hint',
        'ai-vs-ai': '👀 AI Hint',
        'human-human': '🎯 Analysis'
    };

    // Check if instant response is available for next hint
    updateHintButtonText(gameMode);

    showHint(data);
    displayHintInfo(data);
});

socket.on('error', (data) => {
    alert('Error: ' + data.message);
});

// Initialize
createBoard();

// Create a standard starting chess position for demo mode
const startingPosition = [
    ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'],
    ['p', 'p', 'p', 'p', 'p', 'p', 'p', 'p'],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    ['P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'],
    ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R']
];

if (socket) {
    // Normal Socket.IO mode
    renderBoard(Array(8).fill().map(() => Array(8).fill(null))); // Empty board initially
} else {
    // Demo mode - show starting position
    console.log('Running in demo mode - displaying starting chess position');
    renderBoard(startingPosition);

    // Add demo mode message
    setTimeout(() => {
        const statusMessage = document.querySelector('.status-message');
        if (statusMessage) {
            statusMessage.textContent = '🎯 Demo Mode: Socket.IO not available. Deploy to Railway/Heroku for full functionality!';
            statusMessage.style.background = '#ff6b35';
        }
    }, 1000);
}
