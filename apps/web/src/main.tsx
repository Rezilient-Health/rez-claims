import React from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, Box, Chip, Container, CssBaseline, Paper, Stack, Typography, ThemeProvider, createTheme } from '@mui/material';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { FrameworkStatusSchema } from '@rez-claims/contracts';

const theme = createTheme({ palette: { primary: { main: '#245d58' }, background: { default: '#f5f7f6' } }, typography: { fontFamily: 'Inter, system-ui, sans-serif' } });
const queryClient = new QueryClient();
function FoundationPage() {
  const status = useQuery({ queryKey: ['framework-status'], queryFn: async () => {
    const response = await fetch('/api/status');
    if (!response.ok) throw new Error('STATUS_UNAVAILABLE');
    return FrameworkStatusSchema.parse(await response.json());
  }, retry: false });
  return <Container maxWidth="md"><Box sx={{ py: 7 }}>
    <Typography variant="overline" color="primary">REZILIENT HEALTH</Typography>
    <Typography variant="h3" component="h1" sx={{ mb: 2 }}>WakeMed claims</Typography>
    <Typography color="text.secondary" sx={{ mb: 4 }}>A workspace for claim review, remittance and payment tracking.</Typography>
    <Paper variant="outlined" sx={{ p: 4 }}><Stack spacing={3}>
      <Box><Chip label="Foundation in development" color="primary" variant="outlined" /></Box>
      <Typography variant="h5" component="h2">Getting the foundation ready</Typography>
      <Typography>Claims processing and review are not available yet. This environment is reserved for synthetic development data.</Typography>
      {status.isPending && <Typography role="status">Checking service connection…</Typography>}
      {status.isError && <Alert severity="warning">The service is unavailable. Check that the local API is running.</Alert>}
      {status.isSuccess && <Alert severity="success">Service connected. Synthetic mode is active; AI assistance is off.</Alert>}
    </Stack></Paper>
  </Box></Container>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><ThemeProvider theme={theme}><CssBaseline/><QueryClientProvider client={queryClient}><BrowserRouter><Routes><Route path="/" element={<FoundationPage/>}/><Route path="*" element={<Container><Typography component="h1" variant="h4" sx={{ py: 6 }}>Page not found</Typography></Container>}/></Routes></BrowserRouter></QueryClientProvider></ThemeProvider></React.StrictMode>);
