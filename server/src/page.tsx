'use client';

import { useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

type Msg = {
  role: 'user' | 'assistant';
  text: string;
  toolCalls?: Array<{ name: string; args: Record<string, unknown>; ok: boolean }>;
};

export default function Home() {
  const [token, setToken] = useState('');
  const [diet, setDiet] = useState('veg');
  const [city, setCity] = useState('Bengaluru');
  const [allergens, setAllergens] = useState('peanut');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [cart, setCart] = useState<any>({ items: [], total_amount: 0, estimated_eta_minutes: 0 });
  const [loading, setLoading] = useState(false);

  async function startSession() {
    const res = await fetch(`${API}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        diet,
        city,
        allergens: allergens.split(',').map((s) => s.trim()).filter(Boolean),
        budget: 500,
      }),
    });
    const data = await res.json();
    setToken(data.token);
    setMessages([
      {
        role: 'assistant',
        text: `Hi! I'm Twiggy Genie (${diet}, ${city}, avoiding: ${allergens || 'none'}). What would you like to order?`,
      },
    ]);
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !token || loading) return;
    const next: Msg[] = [...messages, { role: 'user', text: input.trim() }];
    setMessages(next);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      setMessages([
        ...next,
        {
          role: 'assistant',
          text: data.reply || data.error || 'Done.',
          toolCalls: data.tool_calls || [],
        },
      ]);
      if (data.cart) setCart(data.cart);
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-orange-50 p-6">
        <div className="bg-white rounded-2xl shadow-md p-8 w-full max-w-md space-y-4">
          <h1 className="text-2xl font-bold text-orange-600">Twiggy Genie</h1>
          <p className="text-sm text-gray-600">Set your food profile to start ordering over MCP tools.</p>
          <select value={city} onChange={(e) => setCity(e.target.value)} className="w-full border rounded-lg p-2">
            {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select value={diet} onChange={(e) => setDiet(e.target.value)} className="w-full border rounded-lg p-2">
            <option value="veg">Veg</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-Veg</option>
          </select>
          <input
            value={allergens}
            onChange={(e) => setAllergens(e.target.value)}
            placeholder="Allergens (comma separated, e.g. peanut, dairy)"
            className="w-full border rounded-lg p-2"
          />
          <button
            onClick={startSession}
            className="w-full bg-orange-600 text-white font-semibold py-2.5 rounded-lg hover:bg-orange-700"
          >
            Start Ordering
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 grid grid-cols-1 md:grid-cols-3 gap-4 p-4">
      <section className="md:col-span-2 bg-white rounded-2xl shadow p-4 flex flex-col h-[92vh]">
        <h2 className="text-lg font-bold text-orange-600 border-b pb-2 mb-3">Twiggy Genie Chat</h2>
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {messages.map((m, i) => (
            <div key={i} className={`p-3 rounded-xl text-sm ${m.role === 'user' ? 'bg-orange-100 ml-12' : 'bg-gray-100 mr-12'}`}>
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.toolCalls && m.toolCalls.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.toolCalls.map((tc, j) => (
                    <span
                      key={j}
                      className={`text-xs px-2 py-0.5 rounded-full font-mono ${tc.ok ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}
                    >
                      {tc.name}({tc.ok ? 'ok' : 'blocked'})
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {loading && <p className="text-xs text-gray-500">Thinking and calling MCP tools...</p>}
        </div>
        <form onSubmit={sendMessage} className="mt-3 flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Order something spicy under ₹300, arrives in 30 mins..."
            className="flex-1 border rounded-lg px-3 py-2 text-sm"
          />
          <button className="bg-orange-600 text-white px-4 py-2 rounded-lg text-sm font-semibold">
            Send
          </button>
        </form>
      </section>

      <aside className="bg-white rounded-2xl shadow p-4 h-[92vh] overflow-y-auto">
        <h2 className="text-lg font-bold border-b pb-2 mb-3">Live Cart</h2>
        {cart.items?.length === 0 ? (
          <p className="text-sm text-gray-500">Your cart is empty.</p>
        ) : (
          <div className="space-y-2 text-sm">
            {cart.items.map((item: any) => (
              <div key={item.dish_id} className="flex justify-between border-b pb-1.5">
                <span>{item.quantity}× {item.name}</span>
                <span className="font-medium">₹{item.line_total}</span>
              </div>
            ))}
            <div className="pt-2 font-bold flex justify-between">
              <span>Total</span>
              <span>₹{cart.total_amount}</span>
            </div>
            <p className="text-xs text-gray-500">Estimated ETA: {cart.estimated_eta_minutes} mins</p>
          </div>
        )}
      </aside>
    </main>
  );
}
