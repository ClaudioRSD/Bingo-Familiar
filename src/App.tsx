import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Users, Play, RotateCcw, Trophy, User, Hash, LayoutGrid, LogOut } from 'lucide-react';
import confetti from 'canvas-confetti';

// --- Types ---
type GameState = 'lobby' | 'playing';
type Role = 'caller' | 'player';

interface PlayerInfo {
  id: string;
  name: string;
}

interface HistoryItem {
  id: string;
  room_id: string;
  caller_name: string;
  winner_name: string;
  created_at: string;
}

// --- Utils ---
const generateBingoCard = () => {
  const card: (number | null)[][] = Array(5).fill(null).map(() => Array(5).fill(null));
  const columns = [
    { min: 1, max: 15 },
    { min: 16, max: 30 },
    { min: 31, max: 45 },
    { min: 46, max: 60 },
    { min: 61, max: 75 },
  ];

  for (let col = 0; col < 5; col++) {
    const { min, max } = columns[col];
    const available = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    const selected: number[] = [];
    for (let i = 0; i < 5; i++) {
      const idx = Math.floor(Math.random() * available.length);
      selected.push(available.splice(idx, 1)[0]);
    }
    selected.sort((a, b) => a - b);
    for (let row = 0; row < 5; row++) {
      card[row][col] = selected[row];
    }
  }
  card[2][2] = 0; // Free space
  return card;
};

// --- Components ---

export default function App() {
  const [gameState, setGameState] = useState<GameState>('lobby');
  const [role, setRole] = useState<Role>('player');
  const [name, setName] = useState('');
  const [roomId, setRoomId] = useState('');
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [numbersCalled, setNumbersCalled] = useState<number[]>([]);
  const [lastNumber, setLastNumber] = useState<number | null>(null);
  const [bingoWinner, setBingoWinner] = useState<string | null>(null);
  const [card, setCard] = useState<(number | null)[][]>([]);
  const [marked, setMarked] = useState<boolean[][]>(
    Array(5).fill(null).map(() => Array(5).fill(false))
  );
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ws = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (gameState === 'lobby') {
      fetch('/api/history')
        .then(res => res.json())
        .then(data => setHistory(data))
        .catch(err => console.error('Erro ao buscar histórico:', err));
    }
  }, [gameState]);

  const connect = useCallback((isCaller: boolean) => {
    if (!name || !roomId) {
      setError('Por favor, preencha seu nome e o código da sala.');
      return;
    }

    setError(null);
    setIsConnecting(true);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}`);
    ws.current = socket;

    socket.onopen = () => {
      socket.send(JSON.stringify({
        type: 'join',
        roomId: roomId.trim().toUpperCase(),
        name,
        isCaller
      }));
      setGameState('playing');
      setRole(isCaller ? 'caller' : 'player');
      setIsConnecting(false);
      if (!isCaller) {
        setCard(generateBingoCard());
        const initialMarked = Array(5).fill(null).map(() => Array(5).fill(false));
        initialMarked[2][2] = true; // Free space
        setMarked(initialMarked);
      }
    };

    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      switch (data.type) {
        case 'room_update':
          setPlayers(data.players);
          setNumbersCalled(data.numbersCalled);
          if (data.numbersCalled.length > 0) {
            setLastNumber(data.numbersCalled[data.numbersCalled.length - 1]);
          }
          break;
        case 'number_drawn':
          setLastNumber(data.number);
          setNumbersCalled(data.history);
          break;
        case 'bingo_called':
          setBingoWinner(data.playerName);
          confetti({
            particleCount: 150,
            spread: 70,
            origin: { y: 0.6 }
          });
          break;
        case 'game_reset':
          setNumbersCalled([]);
          setLastNumber(null);
          setBingoWinner(null);
          setMarked(m => {
            const newM = Array(5).fill(null).map(() => Array(5).fill(false));
            newM[2][2] = true;
            return newM;
          });
          break;
      }
    };

    socket.onerror = (err) => {
      console.error("Erro na conexão:", err);
      setError('Não foi possível conectar ao servidor. Tente novamente.');
      setIsConnecting(false);
    };

    socket.onclose = () => {
      if (gameState === 'playing') {
        setError('A conexão com o servidor foi perdida.');
        setGameState('lobby');
      }
      setIsConnecting(false);
    };
  }, [name, roomId, gameState]);

  const drawNumber = () => {
    ws.current?.send(JSON.stringify({ type: 'draw' }));
  };

  const callBingo = () => {
    ws.current?.send(JSON.stringify({ type: 'bingo' }));
  };

  const resetGame = () => {
    ws.current?.send(JSON.stringify({ type: 'reset' }));
  };

  const toggleMark = (row: number, col: number) => {
    if (row === 2 && col === 2) return;
    const newMarked = [...marked.map(r => [...r])];
    newMarked[row][col] = !newMarked[row][col];
    setMarked(newMarked);
  };

  const leaveRoom = () => {
    ws.current?.close();
    setGameState('lobby');
    setNumbersCalled([]);
    setLastNumber(null);
    setBingoWinner(null);
  };

  if (gameState === 'lobby') {
    return (
      <div className="min-h-screen bg-[#f5f5f0] flex items-center justify-center p-4 font-serif">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white p-8 rounded-[32px] shadow-xl max-w-md w-full border border-black/5"
        >
          <div className="text-center mb-8">
            <h1 className="text-5xl font-black text-[#5A5A40] mb-2 tracking-tight">BINGO</h1>
            <p className="text-[#5A5A40]/60 italic">Familiar e Divertido</p>
          </div>

          <div className="space-y-6">
            {error && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="p-3 bg-red-50 text-red-600 text-xs font-bold rounded-xl border border-red-100"
              >
                {error}
              </motion.div>
            )}
            <div>
              <label className="block text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-2 ml-1">Seu Nome</label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. Vovó Maria"
                className="w-full px-6 py-4 rounded-2xl bg-[#f5f5f0] border-none focus:ring-2 focus:ring-[#5A5A40] outline-none transition-all"
              />
            </div>

            <div>
              <label className="block text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-2 ml-1">Código da Sala</label>
              <input 
                type="text" 
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                placeholder="Ex. DOMINGO"
                className="w-full px-6 py-4 rounded-2xl bg-[#f5f5f0] border-none focus:ring-2 focus:ring-[#5A5A40] outline-none transition-all uppercase"
              />
            </div>

            <div className="grid grid-cols-2 gap-4 pt-4">
              <button 
                onClick={() => connect(false)}
                disabled={isConnecting}
                className="flex flex-col items-center justify-center gap-3 p-6 rounded-3xl bg-[#f5f5f0] hover:bg-[#5A5A40] hover:text-white transition-all group disabled:opacity-50"
              >
                <Users className="w-8 h-8 opacity-60 group-hover:opacity-100" />
                <span className="font-bold text-sm">{isConnecting ? 'Conectando...' : 'Ser Jogador'}</span>
              </button>
              <button 
                onClick={() => connect(true)}
                disabled={isConnecting}
                className="flex flex-col items-center justify-center gap-3 p-6 rounded-3xl bg-[#5A5A40] text-white hover:bg-[#4a4a34] transition-all disabled:opacity-50"
              >
                <Play className="w-8 h-8" />
                <span className="font-bold text-sm">{isConnecting ? 'Conectando...' : 'Ser Cantor'}</span>
              </button>
            </div>
            
            <p className="text-[10px] text-center text-[#5A5A40]/40 italic">
              Dica: Abra o app em duas abas para testar o multiplayer sozinho!
            </p>
          </div>

          {history.length > 0 && (
            <div className="mt-12 pt-8 border-t border-black/5">
              <h3 className="text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-4 flex items-center gap-2">
                <Trophy className="w-4 h-4" /> Últimos Ganhadores
              </h3>
              <div className="space-y-3">
                {history.map(item => (
                  <div key={item.id} className="flex justify-between items-center p-3 rounded-2xl bg-[#f5f5f0]/50 text-sm">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-yellow-400/20 flex items-center justify-center text-yellow-700">
                        <Trophy className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="font-bold text-[#5A5A40]">{item.winner_name}</p>
                        <p className="text-[10px] text-[#5A5A40]/40 uppercase tracking-tighter">Sala: {item.room_id}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-[#5A5A40]/60 font-medium">
                        {new Date(item.created_at).toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f0] font-serif text-[#1a1a1a]">
      {/* Header */}
      <header className="bg-white border-b border-black/5 px-6 py-4 flex justify-between items-center sticky top-0 z-10">
        <div className="flex items-center gap-4">
          <div className="bg-[#5A5A40] text-white p-2 rounded-xl">
            <Hash className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-bold text-lg leading-tight">Sala: {roomId.toUpperCase()}</h2>
            <p className="text-xs text-black/40 flex items-center gap-1">
              <Users className="w-3 h-3" /> {players.length} conectados
            </p>
          </div>
        </div>
        <button 
          onClick={leaveRoom}
          className="p-2 hover:bg-red-50 text-red-500 rounded-xl transition-colors"
        >
          <LogOut className="w-6 h-6" />
        </button>
      </header>

      <main className="max-w-5xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Game Info */}
        <div className="lg:col-span-4 space-y-6">
          {/* Last Number Display */}
          <div className="bg-white p-8 rounded-[32px] shadow-sm text-center border border-black/5 relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-[#5A5A40]/10" />
            <p className="text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-4">Último Número</p>
            <AnimatePresence mode="wait">
              <motion.div
                key={lastNumber}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 1.5, opacity: 0 }}
                className="text-9xl font-black text-[#5A5A40]"
              >
                {lastNumber || '--'}
              </motion.div>
            </AnimatePresence>
            {role === 'caller' && (
              <button 
                onClick={drawNumber}
                disabled={numbersCalled.length >= 75}
                className="mt-8 w-full py-4 bg-[#5A5A40] text-white rounded-2xl font-bold hover:bg-[#4a4a34] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <Play className="w-5 h-5 fill-current" />
                Sortear Número
              </button>
            )}
          </div>

          {/* Winner Banner */}
          <AnimatePresence>
            {bingoWinner && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-yellow-100 border-2 border-yellow-400 p-6 rounded-[32px] text-center"
              >
                <Trophy className="w-12 h-12 text-yellow-600 mx-auto mb-2" />
                <h3 className="text-2xl font-black text-yellow-800">¡BINGO!</h3>
                <p className="text-yellow-700 font-bold">{bingoWinner} ganhou!</p>
                {role === 'caller' && (
                  <button 
                    onClick={resetGame}
                    className="mt-4 flex items-center gap-2 mx-auto text-yellow-800 font-bold hover:underline"
                  >
                    <RotateCcw className="w-4 h-4" /> Reiniciar Jogo
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Player List */}
          <div className="bg-white p-6 rounded-[32px] shadow-sm border border-black/5">
            <h3 className="text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-4 flex items-center gap-2">
              <Users className="w-4 h-4" /> Jogadores
            </h3>
            <div className="space-y-3">
              {players.map(p => (
                <div key={p.id} className="flex items-center gap-3 p-2 rounded-xl hover:bg-[#f5f5f0] transition-colors">
                  <div className="w-8 h-8 rounded-full bg-[#5A5A40]/10 flex items-center justify-center text-[#5A5A40]">
                    <User className="w-4 h-4" />
                  </div>
                  <span className="font-medium">{p.name} {p.name === name ? '(Você)' : ''}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Board/Card */}
        <div className="lg:col-span-8 space-y-6">
          {role === 'player' ? (
            <div className="space-y-6">
              <div className="bg-white p-6 rounded-[32px] shadow-sm border border-black/5">
                <div className="flex justify-between items-center mb-6">
                  <h3 className="text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 flex items-center gap-2">
                    <LayoutGrid className="w-4 h-4" /> Seu Cartão
                  </h3>
                  <button 
                    onClick={callBingo}
                    className="px-6 py-2 bg-yellow-400 text-yellow-900 rounded-full font-black text-sm hover:bg-yellow-500 transition-colors shadow-sm"
                  >
                    GRITAR BINGO!
                  </button>
                </div>
                
                <div className="grid grid-cols-5 gap-2 sm:gap-4">
                  {['B', 'I', 'N', 'G', 'O'].map(letter => (
                    <div key={letter} className="text-center font-black text-2xl text-[#5A5A40]/30 py-2">
                      {letter}
                    </div>
                  ))}
                  {card.map((row, rowIndex) => (
                    row.map((num, colIndex) => (
                      <motion.button
                        key={`${rowIndex}-${colIndex}`}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => toggleMark(rowIndex, colIndex)}
                        className={`
                          aspect-square flex items-center justify-center rounded-2xl sm:rounded-[24px] text-xl sm:text-3xl font-black transition-all
                          ${marked[rowIndex][colIndex] 
                            ? 'bg-[#5A5A40] text-white shadow-inner' 
                            : 'bg-[#f5f5f0] text-[#5A5A40] hover:bg-[#eaeaed]'}
                          ${num === 0 ? 'opacity-50' : ''}
                        `}
                      >
                        {num === 0 ? '★' : num}
                      </motion.button>
                    ))
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white p-8 rounded-[32px] shadow-sm border border-black/5">
              <h3 className="text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-6">Painel do Cantor (1-75)</h3>
              <div className="grid grid-cols-10 gap-2">
                {Array.from({ length: 75 }, (_, i) => i + 1).map(num => (
                  <div 
                    key={num}
                    className={`
                      aspect-square flex items-center justify-center rounded-lg text-sm font-bold transition-all
                      ${numbersCalled.includes(num) 
                        ? 'bg-[#5A5A40] text-white' 
                        : 'bg-[#f5f5f0] text-[#5A5A40]/30'}
                    `}
                  >
                    {num}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* History / Called Numbers (for players) */}
          {role === 'player' && (
            <div className="bg-white p-6 rounded-[32px] shadow-sm border border-black/5">
              <h3 className="text-xs uppercase tracking-widest font-bold text-[#5A5A40]/50 mb-4">Números Sorteados</h3>
              <div className="flex flex-wrap gap-2">
                {numbersCalled.slice().reverse().map((num, i) => (
                  <motion.div
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    key={`${num}-${i}`}
                    className={`
                      w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm
                      ${i === 0 ? 'bg-[#5A5A40] text-white ring-4 ring-[#5A5A40]/20' : 'bg-[#f5f5f0] text-[#5A5A40]'}
                    `}
                  >
                    {num}
                  </motion.div>
                ))}
                {numbersCalled.length === 0 && <p className="text-black/20 italic text-sm">Aguardando o primeiro número...</p>}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
