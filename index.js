  const express = require('express');
  const cors = require('cors');
  const app = express();
  const post =process.env.PORT || 3000;
   


//   Middleware
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
    res.send('Welcome to the TradeLinker server side!');
});

app.listen(post,()=>{
    console.log(`Server is running on port ${post}`);
})