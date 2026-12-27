import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Flame, Sparkles, Package, User, LogOut, Menu, X, ShoppingBag } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export function Navbar({ onToggleMobileCart }: { onToggleMobileCart?: () => void }) {
  const { user, logout } = useAuth();
  const { cart } = useCart();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const isActive = (path: string) => location.pathname.startsWith(path);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6">
        <Link to={user ? '/chat' : '/'} className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500 text-white shadow-sm group-hover:bg-orange-600 transition-colors">
            <Flame className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <span className="text-lg font-extrabold tracking-tight text-neutral-900">Twiggy</span>
            <span className="ml-1.5 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-orange-600 border border-orange-100">
              Genie AI
            </span>
          </div>
        </Link>

        {user ? (
          <>
            <nav className="hidden md:flex items-center gap-1">
              <Link
                to="/chat"
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive('/chat')
                    ? 'bg-orange-50 text-orange-600'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Genie Chat
              </Link>
              <Link
                to="/orders"
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive('/orders')
                    ? 'bg-orange-50 text-orange-600'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                }`}
              >
                <Package className="h-4 w-4" />
                Orders
              </Link>
              <Link
                to="/profile"
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive('/profile')
                    ? 'bg-orange-50 text-orange-600'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                }`}
              >
                <User className="h-4 w-4" />
                Profile
              </Link>
            </nav>

            <div className="hidden md:flex items-center gap-3">
              <div className="flex items-center gap-2 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="capitalize">{user.diet}</span>
                <span className="text-neutral-300">|</span>
                <span>{user.city}</span>
                <span className="text-neutral-300">|</span>
                <span>₹{user.defaultBudget}</span>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>

            <div className="flex md:hidden items-center gap-2">
              {onToggleMobileCart && (
                <button
                  onClick={onToggleMobileCart}
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-200 text-neutral-700"
                  aria-label="Open cart"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {cart && cart.itemCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white">
                      {cart.itemCount}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={() => setMenuOpen((o) => !o)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-200 text-neutral-700"
                aria-label="Toggle menu"
              >
                {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2.5">
            <Link
              to="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-100 transition-colors"
            >
              Log in
            </Link>
            <Link
              to="/register"
              className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 transition-colors"
            >
              Get Started
            </Link>
          </div>
        )}
      </div>

      {user && menuOpen && (
        <div className="border-t border-neutral-200 bg-white px-4 py-3 md:hidden space-y-1">
          <Link to="/chat" onClick={() => setMenuOpen(false)} className="block rounded-lg px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-orange-50">
            Genie Chat
          </Link>
          <Link to="/orders" onClick={() => setMenuOpen(false)} className="block rounded-lg px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-orange-50">
            Orders
          </Link>
          <Link to="/profile" onClick={() => setMenuOpen(false)} className="block rounded-lg px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-orange-50">
            Profile ({user.diet} · {user.city})
          </Link>
          <button
            onClick={() => {
              setMenuOpen(false);
              handleLogout();
            }}
            className="w-full text-left rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
          >
            Sign out
          </button>
        </div>
      )}
    </header>
  );
}
