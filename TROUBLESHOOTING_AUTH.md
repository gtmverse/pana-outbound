# Troubleshooting Authentication Errors

## Common Issues

### 401 Unauthorized on Login

**Possible causes:**
1. **User doesn't exist** - Email not registered
2. **Wrong password** - Password doesn't match
3. **User account inactive** - Account is disabled
4. **Email format issue** - Invalid email format

**How to check:**
- Check backend logs for detailed error
- Verify user exists in database
- Check if password is correct
- Verify email format

**Solution:**
- Create user via signup first
- Or create superuser: `python manage.py createsuperuser`

### 400 Bad Request on Signup

**Possible causes:**
1. **Password validation failed** - Password doesn't meet requirements
2. **Email already exists** - User with this email already registered
3. **Missing required fields** - Required fields not provided
4. **Invalid email format** - Email format is invalid

**Django Password Requirements:**
- Minimum 8 characters (if AUTH_PASSWORD_VALIDATORS includes MinimumLengthValidator)
- Cannot be too common
- Cannot be all numeric
- Cannot be too similar to user info

**How to check:**
- Check browser console for error details
- Check backend logs
- Verify all required fields are filled
- Try a stronger password

## Testing

### Create Test User via Django Shell

```bash
cd backend
python manage.py shell
```

```python
from apps.users.models import User
user = User.objects.create_user(
    email='test@example.com',
    password='TestPassword123!',
    name='Test User'
)
print(f"User created: {user.email}")
```

### Test Login via API

```bash
curl -X POST http://localhost:8000/api/auth/login/ \
  -H "Content-Type: application/json" \
  -d '{"email": "test@example.com", "password": "TestPassword123!"}'
```

### Test Signup via API

```bash
curl -X POST http://localhost:8000/api/auth/signup/ \
  -H "Content-Type: application/json" \
  -d '{
    "email": "newuser@example.com",
    "password": "SecurePass123!",
    "first_name": "John",
    "last_name": "Doe",
    "company": "Test Corp"
  }'
```

## Error Messages

The backend now returns detailed error messages:

**Login Error:**
```json
{
  "error": "Invalid email or password.",
  "detail": "Invalid email or password.",
  "errors": {...}
}
```

**Signup Error:**
```json
{
  "error": "A user with this email already exists.",
  "detail": "A user with this email already exists.",
  "errors": {
    "email": ["A user with this email already exists."]
  }
}
```

## Quick Fixes

### If login fails:
1. Verify user exists
2. Check password is correct
3. Try creating new user via signup

### If signup fails:
1. Check password meets requirements (8+ chars, not common)
2. Verify email is not already registered
3. Check all required fields are provided
4. Try different email/password combination

## Password Requirements

Django's default password validators require:
- ✅ Minimum 8 characters
- ✅ Not too common (not in common password list)
- ✅ Not all numeric
- ✅ Not too similar to user information

**Recommended password format:**
- At least 8 characters
- Mix of uppercase, lowercase, numbers, and symbols
- Example: `SecurePass123!`

