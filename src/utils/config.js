const fs = require('fs');
const path = require('path');

// Load training data and game database
let trainingData, gameDatabase;

try {
  trainingData = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ai_training_data.json'), 'utf8'));
  gameDatabase = JSON.parse(fs.readFileSync(path.join(__dirname, '../../game_database.json'), 'utf8'));
} catch (error) {
  console.error('Error loading training data:', error);
  trainingData = {};
  gameDatabase = {};
}

module.exports = {
  trainingData,
  gameDatabase
};
