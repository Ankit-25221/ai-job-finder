require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const TINYFISH_API_KEY = process.env.TINYFISH_API_KEY;

// Step 1 — Start the job search, return run_id immediately
app.post('/api/search-jobs', async (req, res) => {
  const { query } = req.body;
  if (!query) return res.status(400).json({ error: 'Query is required' });

  const goal = `
    Go to https://www.naukri.com and search for: "${query}".
    Extract the first 6 job listings from the search results.
    For each job return:
    1. Job title
    2. Company name
    3. Location
    4. Experience required
    5. Key skills (up to 3)
    6. Job URL link
    Return ONLY a valid JSON object in this exact format:
    {"jobs": [{"title": "...", "company": "...", "location": "...", "experience": "...", "skills": ["skill1", "skill2"], "url": "..."}]}
  `;

  try {
    console.log('🔍 Starting job search for:', query);

    const response = await fetch('https://agent.tinyfish.ai/v1/automation/run-async', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': TINYFISH_API_KEY,
      },
      body: JSON.stringify({
        url: 'https://www.naukri.com',
        goal: goal,
        browser_profile: 'stealth',
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('TinyFish error:', errText);
      return res.status(500).json({ error: 'TinyFish API error: ' + errText });
    }

    const data = await response.json();
    console.log('✅ Run started:', data.run_id);
    return res.json({ run_id: data.run_id });

  } catch (error) {
    console.error('Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

// Step 2 — Poll for results using run_id
app.get('/api/check-job/:runId', async (req, res) => {
  const { runId } = req.params;

  try {
    const response = await fetch(`https://agent.tinyfish.ai/v1/runs/${runId}`, {
      headers: {
        'X-API-Key': TINYFISH_API_KEY,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(500).json({ error: errText });
    }

    const data = await response.json();
    console.log('📊 Full run data:', JSON.stringify(data));

    if (data.status === 'COMPLETED') {
      let jobs = [];

      // Try every possible location TinyFish might put the result
      const rawResult = data.result || data.resultJson || data.output || data.data || '';

      console.log('📦 Raw result type:', typeof rawResult);
      console.log('📦 Raw result:', JSON.stringify(rawResult).substring(0, 500));

      if (typeof rawResult === 'object' && rawResult !== null) {
        jobs = rawResult.jobs || rawResult || [];
      }

      if (typeof rawResult === 'string' && rawResult.length > 0) {
        try {
          const cleaned = rawResult
            .replace(/```json/g, '')
            .replace(/```/g, '')
            .trim();
          const parsed = JSON.parse(cleaned);
          jobs = parsed.jobs || parsed || [];
        } catch (e) {
          console.log('JSON parse failed, trying regex extraction');
          // Try to extract JSON object from string
          const match = rawResult.match(/\{[\s\S]*\}/);
          if (match) {
            try {
              const parsed = JSON.parse(match[0]);
              jobs = parsed.jobs || parsed || [];
            } catch (e2) {
              console.log('Regex extraction also failed');
            }
          }
        }
      }

      // If jobs is an object not array, wrap it
      if (!Array.isArray(jobs)) {
        jobs = Object.values(jobs).filter(j => typeof j === 'object');
      }

      console.log('✅ Final jobs count:', jobs.length);
      return res.json({ status: 'COMPLETED', jobs, rawResult });
    }

    if (data.status === 'FAILED') {
      return res.json({ 
        status: 'FAILED', 
        error: data.error?.message || 'Agent failed to complete the search' 
      });
    }

    return res.json({ status: data.status || 'RUNNING' });

  } catch (error) {
    console.error('Poll error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ AI Job Finder running at http://localhost:${PORT}`);
});