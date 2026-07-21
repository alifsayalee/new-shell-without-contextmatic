import { CardStatusPanel } from './components/CardStatusPanel';

export function App() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>Shell Driver Assist</h1>
        <p>Lost your fuel card? Freeze it now. Found it again? Unfreeze it just as fast.</p>
      </header>
      <main>
        <CardStatusPanel />
      </main>
    </div>
  );
}
