

const LoadingSpinner = () => (
  <div className="flex justify-center items-center w-full h-full p-4">
    <div style={{
      width: '24px',
      height: '24px',
      border: '3px solid var(--bg-surface)',
      borderTopColor: 'var(--accent)',
      borderRadius: '50%',
      animation: 'spin 1s linear infinite'
    }} />
  </div>
);

export default LoadingSpinner;
