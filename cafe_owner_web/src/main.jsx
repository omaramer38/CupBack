import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected render error' };
  }

  componentDidCatch(error, info) {
    console.error('Portal UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', fontFamily: 'Cairo, sans-serif', direction: 'rtl' }}>
          <div style={{ maxWidth: '420px', background: '#fff', borderRadius: '16px', padding: '24px', border: '1px solid #eadfd2', textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 8px' }}>حدث خطأ غير متوقع في الواجهة</h2>
            <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#6b5b4d' }}>{this.state.message}</p>
            <button type="button" className="button button-primary" onClick={() => window.location.reload()}>
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>,
);
