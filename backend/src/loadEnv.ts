import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

const local = path.resolve(process.cwd(), '.env');
const parent = path.resolve(process.cwd(), '../.env');

if (fs.existsSync(local)) dotenv.config({ path: local });
else if (fs.existsSync(parent)) dotenv.config({ path: parent });
